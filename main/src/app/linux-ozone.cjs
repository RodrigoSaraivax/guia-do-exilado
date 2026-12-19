'use strict';
// Electron picks the Ozone backend before this file runs. An appended switch reaches only child
// processes, so the process replaces itself with --ozone-platform=x11 on the real command line.
// A switch already given by the player wins. GDE_OZONE_RELAUNCHED stops a loop if the flag did not stick.

function ozoneFlagGiven(argv) {
  return argv.some((a, i) => a === '--ozone-platform=x11' || a === '--ozone-platform=wayland' || a.startsWith('--ozone-platform=') || (a === '--ozone-platform' && argv[i + 1]));
}

function ozoneRelaunchPlan({ platform, argv, env, ozoneSwitch }) {
  if (platform !== 'linux') return { relaunch: false, args: argv.slice(1) };
  if (env.GDE_OZONE_RELAUNCHED === '1') return { relaunch: false, args: argv.slice(1) };
  if (ozoneFlagGiven(argv) || ozoneSwitch) return { relaunch: false, args: argv.slice(1) };
  const wayland = !!(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland');
  if (!wayland || !env.DISPLAY) return { relaunch: false, args: argv.slice(1) };
  return { relaunch: true, args: [...argv.slice(1), '--ozone-platform=x11'] };
}

function relaunchWithX11(app) {
  let ozoneSwitch = '';
  try {
    ozoneSwitch = app.commandLine.getSwitchValue('ozone-platform') || '';
  } catch {
    ozoneSwitch = '';
  }
  const plan = ozoneRelaunchPlan({
    platform: process.platform,
    argv: process.argv,
    env: process.env,
    ozoneSwitch,
  });
  if (!plan.relaunch || typeof process.execve !== 'function') return false;
  try {
    process.env.GDE_OZONE_RELAUNCHED = '1';
    process.execve(process.execPath, [process.execPath, ...plan.args], process.env);
  } catch {
    return false;
  }
  return true;
}

Object.assign(exports, { ozoneRelaunchPlan, relaunchWithX11 });
