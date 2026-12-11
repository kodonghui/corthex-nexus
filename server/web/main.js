// The page's start: the screen its address names, run in the shell.

import { canonicalPageHref, parseAddress } from './address.js';
import { MISSING, SCREENS } from './screens.js';
import { startShell } from './shell.js';
import { startCurrentView } from './current-view.js';

const target = canonicalPageHref(globalThis.location.pathname, globalThis.location.search, globalThis.location.hash);
if (target !== null) globalThis.history.replaceState(globalThis.history.state, '', target);
const address = parseAddress(globalThis.location.pathname, globalThis.location.search, globalThis.location.hash);
startShell(document.getElementById('app'), address === null ? MISSING : SCREENS[address.screen], address ?? {});
startCurrentView();
