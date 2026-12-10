const biz = require('./business');

const ACTIONS = ['view', 'create', 'update', 'delete'];

const PERMISSIONS = [
  { key: 'calls', label: 'Call Log', group: 'Call Center' },
  { key: 'clients', label: 'Client Details', group: 'Call Center' },
  { key: 'assign', label: 'Assign Numbers', group: 'Call Center' },
  { key: 'cashier', label: 'Cashier', group: 'Cashier' },
  {
    key: 'cashierDate',
    label: 'Cashier date limit',
    group: 'Cashier',
    actions: ['view', 'update'],
    actionLabels: { view: 'bypass', update: 'set days' },
    hint: 'Bypass lets that role finalize any date. Set days is how many days back everyone else may go. Only Admin can save that number, and turning Set days off blocks Admin.',
  },
  { key: 'history', label: 'Past Records', group: 'Records' },
  { key: 'masters', label: 'Create Menu', group: 'Records' },
  { key: 'reports', label: 'Reports', group: 'Records' },
  { key: 'accounts', label: 'Accounts', group: 'Accounts' },
  { key: 'transfer', label: 'Cash Transfer', group: 'Accounts' },
  { key: 'expenses', label: 'Expenses', group: 'Accounts' },
  { key: 'approvals', label: 'Job Approvals', group: 'Manager' },
  { key: 'commission', label: 'Commission', group: 'Manager' },
  { key: 'access', label: 'Access Code', group: 'Manager' },
  { key: 'users', label: 'Users', group: 'Utilities' },
  { key: 'acl', label: 'Access Control', group: 'Utilities' },
  { key: 'firebase', label: 'Firebase', group: 'Utilities' },
];

const ROLES = ['CallCenter', 'Cashier', 'History', 'Account', 'Admin', 'Rider'];
const SCREENS = new Set(PERMISSIONS.map((item) => item.key));

const DEFAULTS = {
  CallCenter: grant(['calls', 'clients', 'assign', 'masters'], ACTIONS).concat(grant(['history', 'reports'], ['view'])),
  Cashier: grant(['cashier', 'masters'], ACTIONS).concat(grant(['history', 'reports', 'clients'], ['view'])),
  History: grant(['history'], ['view']),
  Account: grant(['cashier', 'accounts', 'transfer', 'expenses', 'masters'], ACTIONS).concat(grant(['history', 'reports'], ['view'])),
  Admin: grant(['approvals', 'commission', 'access'], ACTIONS)
    .concat(grant(['history', 'reports', 'clients'], ['view']))
    .concat(grant(['cashierDate'], ['update'])),
  Rider: grant(['clients'], ['view']),
};

function grant(screens, actions) {
  return screens.flatMap((screen) => actions.map((action) => `${screen}:${action}`));
}

function expand(list) {
  const out = [];
  for (const key of list || []) {
    if (typeof key !== 'string' || !key.includes(':')) continue;
    const [screen, action] = key.split(':');
    if (SCREENS.has(screen) && ACTIONS.includes(action)) out.push(`${screen}:${action}`);
  }
  return [...new Set(out)];
}

function fromSaved(role, list) {
  const keys = (list || []).filter((key) => typeof key === 'string');
  if (!keys.length) return (DEFAULTS[role] || []).slice();
  if (keys.some((key) => key.includes(':'))) return expand(keys);
  const defaults = DEFAULTS[role] || [];
  return keys.filter((key) => SCREENS.has(key)).flatMap((screen) => {
    const actions = defaults
      .filter((key) => key.startsWith(`${screen}:`))
      .map((key) => key.split(':')[1]);
    return grant([screen], actions.length ? actions : ['view']);
  });
}

function withClientAccess(role, list) {
  const next = [...(list || [])];
  if (['Admin', 'Cashier', 'Rider'].includes(role) && !next.includes('clients:view')) next.push('clients:view');
  return [...new Set(next)];
}

function withCashierDateDefault(role, list) {
  if (biz.setting('acl_cashier_date', '') === '1') return list;
  const extra = (DEFAULTS[role] || []).filter((key) => key.startsWith('cashierDate:'));
  return [...new Set([...(list || []), ...extra])];
}

function permissionsFor(group) {
  if (group === 'SAdmin') return grant([...SCREENS], ACTIONS);
  const saved = readMap();
  return withCashierDateDefault(
    group,
    withClientAccess(group, fromSaved(group, Array.isArray(saved[group]) ? saved[group] : DEFAULTS[group]))
  );
}

function readMap() {
  const raw = biz.setting('acl', '');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function matrix() {
  const saved = readMap();
  const roles = {};
  for (const role of ROLES) {
    roles[role] = withCashierDateDefault(
      role,
      withClientAccess(role, fromSaved(role, Array.isArray(saved[role]) ? saved[role] : DEFAULTS[role]))
    );
  }
  return { permissions: PERMISSIONS, actions: ACTIONS, roles, locked: ['SAdmin'] };
}

function saveMatrix(input, options = {}) {
  const next = {};
  for (const role of ROLES) {
    next[role] = expand(Array.isArray(input?.[role]) ? input[role] : DEFAULTS[role]);
  }
  biz.setSetting('acl', JSON.stringify(next));
  if (options.cashierDateSeen) biz.setSetting('acl_cashier_date', '1');
  return matrix();
}

function can(group, keys) {
  if (group === 'SAdmin') return true;
  const owned = new Set(permissionsFor(group));
  return keys.some((key) => owned.has(key) || (!String(key).includes(':') && owned.has(`${key}:view`)));
}

module.exports = { PERMISSIONS, ACTIONS, ROLES, permissionsFor, matrix, saveMatrix, can };
