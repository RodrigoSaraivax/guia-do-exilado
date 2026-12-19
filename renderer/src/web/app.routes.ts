import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, Router, Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'macros', loadComponent: () => import('./macros/macro-menu.component').then((m) => m.MacroMenuComponent) },
  { path: 'regex-quick', loadComponent: () => import('./stash-search/quick-regex.component').then((m) => m.QuickRegexComponent) },
  { path: 'price', loadComponent: () => import('./price-check/price-check.component').then((m) => m.PriceCheckComponent) },
  { path: 'price-tip', loadComponent: () => import('./price-check/trade/price-tip.component').then((m) => m.PriceTipComponent) },
  { path: 'item', loadComponent: () => import('./item-check/item-info.component').then((m) => m.ItemInfoComponent) },
  { path: 'compare', loadComponent: () => import('./compare/compare-overlay.component').then((m) => m.CompareOverlayComponent) },
  { path: 'widget/alarm', loadComponent: () => import('./alarms/widget-alarm.component').then((m) => m.WidgetAlarmComponent) },
  { path: 'widget/note', loadComponent: () => import('./notes/widget-note.component').then((m) => m.WidgetNoteComponent) },
  { path: 'layouts', loadComponent: () => import('./leveling/zone-layouts.component').then((m) => m.ZoneLayoutsComponent) },
  { path: 'hud', loadComponent: () => import('./leveling/hud.component').then((m) => m.HudComponent) },
  // --- slot: gems ---
  { path: 'gems', loadComponent: () => import('./gems/gems-overlay.component').then((m) => m.GemsOverlayComponent) },

  // --- slot: tree ---
  { path: 'tree', loadComponent: () => import('./passive-tree/tree-overlay.component').then((m) => m.TreeOverlayComponent) },

  // --- slot: stash ---
  { path: 'stash-prices', loadComponent: () => import('./stash-prices/stash-overlay.component').then((m) => m.StashOverlayComponent) },

  // --- slot: runes ---
  { path: 'runes', loadComponent: () => import('./runes/runes-overlay.component').then((m) => m.RunesOverlayComponent) },

  // --- slot: follow ---
  { path: 'follow', loadComponent: () => import('./builds/follow/card/follow-card.component').then((m) => m.FollowCardComponent) },
  { path: 'notice', loadComponent: () => import('./builds/follow/notice/follow-notice.component').then((m) => m.FollowNoticeComponent) },

  // --- slot: live ---
  { path: 'live-card', loadComponent: () => import('./live-search/live-card.component').then((m) => m.LiveCardComponent) },

  // --- slot: castles ---
  { path: 'castles-card', loadComponent: () => import('./castles/castles-card.component').then((m) => m.CastlesCardComponent) },

  {
    path: '',
    loadComponent: () => import('./shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'campanha' },
      { path: 'campanha', loadComponent: () => import('./leveling/campaign.component').then((m) => m.CampaignComponent) },
      { path: 'atos', redirectTo: 'campanha' },
      { path: 'mapas', redirectTo: () => inject(Router).parseUrl('/regex?type=maps') },
      { path: 'guias', loadComponent: () => import('./guides/guides.component').then((m) => m.GuidesComponent) },
      {
        path: 'builds',
        // The followed build used to be a Builds sub-tab (?sub=follow).
        canActivate: [(r: ActivatedRouteSnapshot) => (r.queryParamMap.get('sub') === 'follow' ? inject(Router).parseUrl('/minha-build') : true)],
        loadComponent: () => import('./builds/builds.component').then((m) => m.BuildsComponent),
      },
      { path: 'minha-build', loadComponent: () => import('./my-build/my-build.component').then((m) => m.MyBuildComponent) },
      { path: 'meu-personagem', loadComponent: () => import('./my-character/my-character.component').then((m) => m.MyCharacterComponent) },
      { path: 'economia', loadComponent: () => import('./economy/economy.component').then((m) => m.EconomyComponent) },
      { path: 'patrimonio', loadComponent: () => import('./patrimony/patrimony.component').then((m) => m.PatrimonyComponent) },
      { path: 'filtro', loadComponent: () => import('./lootfilter/lootfilter.component').then((m) => m.LootfilterComponent) },
      { path: 'upgrader', loadComponent: () => import('./upgrader/pob-builds.component').then((m) => m.PobBuildsComponent) },
      { path: 'craft', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=craft') },
      { path: 'macros-chat', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=macros') },
      // --- slot: anoints --- (Anoints is a tab inside Tools: /ferramentas?tab=anoints, see tools.component.ts)
      { path: 'castelos', loadComponent: () => import('./castles/castles.component').then((m) => m.CastlesComponent) },
      // --- slot: services ---
      { path: 'servicos', loadComponent: () => import('./services/services.component').then((m) => m.ServicesComponent) },
      { path: 'ferramentas', loadComponent: () => import('./tools/tools.component').then((m) => m.ToolsComponent) },
      { path: 'ajuda', loadComponent: () => import('./help/help.component').then((m) => m.HelpComponent) },
      { path: 'regex', loadComponent: () => import('./stash-search/regex.component').then((m) => m.RegexComponent) },
      { path: 'configuracoes', loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent) },
    ],
  },
  { path: '**', redirectTo: 'campanha' },
];
