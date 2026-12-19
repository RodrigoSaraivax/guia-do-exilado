# Publishes a GitHub Release with the EXEs from release/ (portable + installer).
# Usage: .\scripts\publish-release.ps1 -Tag v0.1.0 -NotesFile path\notes.md
# Uses the GitHub credential already stored by Git Credential Manager (does not print the token).
param(
  [Parameter(Mandatory = $true)][string]$Tag,
  [Parameter(Mandatory = $true)][string]$NotesFile,
  [string]$Repo = 'zahduk/guia-do-exilado'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

# Privacy check of the package before publishing.
# The terms live in scripts\.privacy-patterns.txt (one per line), which git ignores: they never reach the repository.
$patternsFile = Join-Path $PSScriptRoot '.privacy-patterns.txt'
if (-not (Test-Path $patternsFile)) { throw 'Crie scripts\.privacy-patterns.txt com os termos a procurar (um por linha).' }
$own = @(Get-Content $patternsFile -Encoding UTF8 | Where-Object { $_.Trim() })
if (-not $own.Count) { throw 'scripts\.privacy-patterns.txt esta vazio.' }
$patterns = $own + @('C:\Users', 'C:/Users')
function Assert-NoPrivate([string]$text, [string]$where, [string[]]$terms = $patterns) {
  foreach ($p in $terms) {
    if ($text.IndexOf($p.Trim(), [StringComparison]::OrdinalIgnoreCase) -ge 0) { throw "Dado pessoal encontrado em $where (ver .privacy-patterns.txt)." }
  }
}
# The app.asar and every unpacked file the EXEs carry.
$resources = Join-Path (Get-Location) 'release\win-unpacked\resources'
$asarPath = Join-Path $resources 'app.asar'
if (-not (Test-Path -LiteralPath $asarPath)) { throw 'Falta release\win-unpacked\resources\app.asar: rode npm run dist.' }
Assert-NoPrivate ([Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($asarPath))) 'app.asar'
$unpacked = Join-Path $resources 'app.asar.unpacked'
if (Test-Path -LiteralPath $unpacked) {
  Get-ChildItem -LiteralPath $unpacked -Recurse -File | ForEach-Object {
    # Third-party binaries carry their own build paths (koffi.node: C:\Users\windows\...): only the author's terms count there.
    $terms = if ($_.Extension -in '.node', '.dll', '.exe') { $own } else { $patterns }
    Assert-NoPrivate ([Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($_.FullName))) $_.Name $terms
  }
}

# The tag goes on the commit that was built: clean tree, already pushed.
if (git status --porcelain --untracked-files=no) { throw 'Ha mudancas sem commit: o pacote nao bate com o que vai para o GitHub.' }
# electron-builder packs new files too (main/src/**): one outside git would ship without being in the tagged commit.
$untracked = @(git ls-files --others --exclude-standard)
if ($LASTEXITCODE -ne 0) { throw 'Nao deu para listar os arquivos fora do git (git ls-files falhou).' }
if ($untracked.Count) { throw ('Arquivos novos fora do git (adicione ou ignore): ' + (($untracked | Select-Object -First 10) -join ', ')) }
git fetch -q origin main
if ($LASTEXITCODE -ne 0) { throw 'Nao deu para buscar o main do GitHub (git fetch falhou).' }
$head = (git rev-parse HEAD).Trim()
if ($head -ne (git rev-parse origin/main).Trim()) { throw 'O commit atual nao esta no GitHub (faca o push antes).' }
# --exit-code: 0 = the tag exists, 2 = absent, anything else = git could not ask GitHub.
git ls-remote --exit-code --tags origin "refs/tags/$Tag" | Out-Null
$tagCheck = $LASTEXITCODE
if ($tagCheck -eq 0) { throw "A tag $Tag ja existe no GitHub." }
if ($tagCheck -ne 2) { throw 'Nao deu para conferir as tags no GitHub (git ls-remote falhou).' }

# git credential requires LF; the PowerShell pipe sends CRLF, so it goes through a file.
$inFile = Join-Path $env:TEMP ('gde-cred-' + [guid]::NewGuid() + '.txt')
[IO.File]::WriteAllText($inFile, "protocol=https`nhost=github.com`n`n")
try { $cred = cmd /c "git credential fill < `"$inFile`"" } finally { Remove-Item $inFile -Force }
$token = ($cred | Where-Object { $_ -like 'password=*' }) -replace '^password=', ''
if (-not $token) { throw 'Sem credencial do GitHub. Faca um git push antes para logar.' }
$h = @{ Authorization = "Bearer $token"; 'User-Agent' = 'guia-do-exilado-release'; Accept = 'application/vnd.github+json' }
# A draft left by a failed run has no tag yet: two drafts of the same version could be published by mistake.
$old = Invoke-RestMethod -Headers $h -Uri "https://api.github.com/repos/$Repo/releases?per_page=100" | Where-Object { $_.tag_name -eq $Tag }
if ($old) { throw "Ja existe uma Release (talvez rascunho) com a tag $Tag; apague no GitHub antes." }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
# Everything is checked before touching GitHub: the app updater must never see a release without its files.
if ($Tag -ne "v$version") { throw "A tag $Tag nao bate com a versao do package.json (v$version)." }
$files = @(
  @{ Path = "release\Guia do Exilado-$version-portatil.exe"; Name = "Guia-do-Exilado-$version-portatil.exe" },
  @{ Path = "release\Guia do Exilado-$version-instalador.exe"; Name = "Guia-do-Exilado-$version-instalador.exe" }
)
$asarTime = (Get-Item -LiteralPath $asarPath).LastWriteTime
# Last commit that changed what goes into the package (scripts, data importers and docs stay out of it).
$appTime = [DateTimeOffset]::FromUnixTimeSeconds([long](git log -1 --format=%ct HEAD -- . ':!scripts' ':!dataParser' ':!docs' ':!.github' ':!*.md')).LocalDateTime
if ($asarTime -lt $appTime) { throw 'O pacote e mais antigo que o ultimo commit do app: rode npm run dist de novo.' }
# Every temp copy is deleted even when a check, the draft or an upload fails halfway.
try {
  foreach ($f in $files) {
    if (-not (Test-Path -LiteralPath $f.Path)) { throw "Arquivo nao encontrado: $($f.Path)" }
    $item = Get-Item -LiteralPath $f.Path
    # The EXEs come out of the same npm run dist as the scanned app.asar, a few minutes after it.
    $gap = ($item.LastWriteTime - $asarTime).TotalMinutes
    if ($gap -lt 0 -or $gap -gt 30) { throw "$($f.Name) nao e do mesmo build que o app.asar conferido: rode npm run dist de novo." }
    # The copy is what gets hashed and sent: the portable EXE may be open (being tested) and locked for reading.
    $f.Tmp = Join-Path $env:TEMP ('gde-up-' + $f.Name)
    Copy-Item -LiteralPath $f.Path -Destination $f.Tmp -Force
    $f.Size = (Get-Item -LiteralPath $f.Tmp).Length
    $f.Sha = (Get-FileHash -LiteralPath $f.Tmp -Algorithm SHA256).Hash.ToLower()
  }
  $notes = [IO.File]::ReadAllText((Resolve-Path $NotesFile))
  Assert-NoPrivate $notes 'notas da versao'
  $body = @{ tag_name = $Tag; target_commitish = $head; name = "Guia do Exilado $Tag"; body = $notes; draft = $true; prerelease = $false } | ConvertTo-Json
  $rel = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$Repo/releases" -Headers $h -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json; charset=utf-8'

  # The release stays a draft until both files are up; if an upload fails, delete the draft on GitHub and run again.
  foreach ($f in $files) {
    $uri = ($rel.upload_url -replace '\{.*\}', '') + '?name=' + [Uri]::EscapeDataString($f.Name)
    $asset = Invoke-RestMethod -Method Post -Uri $uri -Headers $h -InFile $f.Tmp -ContentType 'application/octet-stream' -TimeoutSec 1800
    if ($asset.state -ne 'uploaded' -or [long]$asset.size -ne $f.Size) { throw "Envio incompleto de $($f.Name): apague o rascunho no GitHub e rode de novo." }
    "enviado: $($f.Name)"
  }
} finally {
  foreach ($f in $files) { if ($f.Tmp) { Remove-Item -LiteralPath $f.Tmp -Force -ErrorAction SilentlyContinue } }
}
# The app updater refuses a file without the SHA-256 GitHub reports, or with a different one: checked before publishing.
# GitHub fills the digest a moment after the upload.
foreach ($f in $files) {
  $a = $null
  for ($i = 0; $i -lt 6 -and -not ($a -and $a.digest); $i++) {
    if ($i) { Start-Sleep -Seconds 5 }
    $assets = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/$($rel.id)/assets?per_page=100" -Headers $h
    $a = $assets | Where-Object { $_.name -eq $f.Name }
  }
  if (-not $a -or [string]$a.digest -ne "sha256:$($f.Sha)") { throw "SHA-256 de $($f.Name) no GitHub nao bate com o arquivo local: o rascunho nao foi publicado." }
  "sha256 $($f.Name): $($f.Sha)"
}
$publish = @{ draft = $false } | ConvertTo-Json
$rel = Invoke-RestMethod -Method Patch -Uri "https://api.github.com/repos/$Repo/releases/$($rel.id)" -Headers $h -Body $publish -ContentType 'application/json'
"release: $($rel.html_url)"
