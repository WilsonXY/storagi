import { ago } from './formatting';
import type { Request } from './request';
import type {
  AgentListing,
  ConnectedAgent as Agent,
  PairingRequest,
  Scope,
} from '../../server/src/contract';
// Settings › Agents: pair a CLI by its short code, list and disconnect agents.
const CODE = /[^BCDFGHJKLMNPQRSTVWXZ]/g;
export const normalizeCode = (value: string) =>
  value.toUpperCase().replace(CODE, '');
// Plain words for the scopes an agent asks for.
export function access(scopes: string[]) {
  const pick = (...pairs: [Scope, string][]) =>
    pairs
      .filter(([scope]) => scopes.includes(scope))
      .map(([, word]) => word)
      .join(', ');
  return [
    {
      allowed: true,
      label: 'Files',
      what: pick(['files:read', 'List, download'], ['files:write', 'upload']),
    },
    {
      allowed: true,
      label: 'Text',
      what: pick(['text:read', 'Read'], ['text:write', 'send']),
    },
    { allowed: false, label: 'Never', what: 'Delete, change settings' },
  ]
    .filter((row) => row.what)
    .map((row) => ({
      ...row,
      what: row.what[0].toUpperCase() + row.what.slice(1),
    }));
}
// One row per permission group: a tick or cross, the group, and its actions.
function permissions(scopes: string[]) {
  const svg = 'http://www.w3.org/2000/svg';
  return access(scopes).flatMap(({ allowed, label, what }) => {
    const icon = document.createElementNS(svg, 'svg'),
      path = document.createElementNS(svg, 'path'),
      dt = document.createElement('dt'),
      dd = document.createElement('dd');
    icon.setAttribute('class', 'i');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', allowed ? 'm3.5 8 3 3 6-6' : 'm4.5 4.5 7 7m0-7-7 7');
    icon.append(path);
    dt.className = allowed ? 'yes' : 'no';
    dt.append(icon, label);
    dd.textContent = what;
    return [dt, dd];
  });
}
function message(error: unknown, conflict = '') {
  const status = (error as { status?: number }).status;
  if (status === 404)
    return 'That code is wrong or has expired. Check it, or get a new code from the agent.';
  if (status === 409 && conflict) return conflict;
  if (!status)
    return "Couldn't reach the host. Check your connection and try again.";
  return (error as Error).message;
}
export function createAgents(root: HTMLElement, request: Request) {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const events = new AbortController();
  const listen = (el: EventTarget, name: string, fn: (event: any) => void) =>
    el.addEventListener(name, fn, { signal: events.signal });
  const card = $('#agents-card'),
    connect = $<HTMLButtonElement>('#agent-connect'),
    form = $<HTMLFormElement>('#agent-pair'),
    input = $<HTMLInputElement>('#agent-code'),
    tick = $<HTMLButtonElement>('#agent-lookup'),
    toggle = $<HTMLButtonElement>('#agents-toggle'),
    panel = $('#agents-panel'),
    list = $('#agents-list'),
    dialog = $<HTMLDialogElement>('#agent-confirm'),
    status = $('#agents-status');
  let alive = true,
    busy = false,
    code = '',
    savedTimer: ReturnType<typeof setTimeout> | undefined;
  const say = (text = '') => {
    if (alive) status.textContent = text;
  };
  function render() {
    tick.disabled = busy || normalizeCode(input.value).length !== 8;
    input.readOnly = busy;
    tick.setAttribute('aria-busy', String(busy));
    tick.setAttribute('aria-label', busy ? 'Checking code…' : 'Check code');
    tick.querySelector('.i')!.toggleAttribute('hidden', busy);
    tick.querySelector('.spin')!.toggleAttribute('hidden', !busy);
  }
  function clearSaved() {
    clearTimeout(savedTimer);
    savedTimer = undefined;
    tick.classList.remove('is-saved');
  }
  function expand(open: boolean, focus = true, clearStatus = true) {
    clearSaved();
    if (!open) {
      if (dialog.open) dialog.close();
      input.value = '';
      code = '';
    }
    form.hidden = !open;
    connect.setAttribute('aria-expanded', String(open));
    if (clearStatus) say();
    render();
    if (focus) (open ? input : connect).focus();
  }
  listen(connect, 'click', () => expand(form.hidden));
  listen(card, 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !form.hidden) {
      e.preventDefault();
      expand(false);
    }
  });
  listen(input, 'input', () => {
    clearSaved(); // a new code right after Approve must not be collapsed away
    say();
    render();
  });
  function closeConfirm() {
    code = '';
    if (dialog.open) dialog.close();
    (tick.disabled ? input : tick).focus();
  }
  listen(form, 'submit', async (e: SubmitEvent) => {
    e.preventDefault();
    if (tick.disabled) return;
    const userCode = normalizeCode(input.value);
    busy = true;
    render();
    say();
    try {
      const found: PairingRequest = await (
        await request('/api/agent/pairings/lookup', {
          method: 'POST',
          body: { userCode },
        })
      ).json();
      if (!alive || form.hidden) return;
      code = userCode;
      $('#agent-confirm-title').textContent = `“${found.name}” wants access`;
      $('#agent-confirm-perms').replaceChildren(...permissions(found.scopes));
      dialog.showModal();
      $('#agent-cancel').focus();
    } catch (error) {
      say(message(error));
    } finally {
      busy = false;
      if (alive) render();
    }
  });
  listen($('#agent-cancel'), 'click', closeConfirm);
  listen(dialog, 'cancel', (e: Event) => {
    e.preventDefault();
    closeConfirm();
  });
  listen($('#agent-approve'), 'click', async () => {
    if (!dialog.open || !code) return;
    const userCode = code;
    code = '';
    dialog.close();
    busy = true;
    render();
    try {
      await request('/api/agent/pairings/approve', {
        method: 'POST',
        body: { userCode },
      });
      if (!alive) return;
      busy = false;
      input.value = '';
      render();
      tick.classList.add('is-saved');
      connect.focus();
      // Collapse after the flash, keeping any status the list refresh set and
      // leaving focus alone unless it would vanish with the code form.
      savedTimer = setTimeout(() => {
        const lost =
          form.contains(document.activeElement) ||
          document.activeElement === document.body;
        expand(false, lost, false);
      }, 900);
      await show(true);
    } catch (error) {
      say(
        message(
          error,
          '20 agents are already connected. Disconnect one, then try again.',
        ),
      );
      if (alive) input.focus();
    } finally {
      busy = false;
      if (alive) render();
    }
  });
  function draw(agents: Agent[]) {
    list.replaceChildren(
      ...agents.map((agent) => {
        const row = document.createElement('li'),
          text = document.createElement('span'),
          name = document.createElement('b'),
          off = document.createElement('button');
        name.textContent = agent.name;
        text.append(
          name,
          ` · ${agent.lastUsedAt ? ago(agent.lastUsedAt) : 'never used'}`,
        );
        off.type = 'button';
        off.className = 'btn btn-outline btn-sm';
        off.textContent = 'Disconnect';
        off.dataset.agent = agent.id;
        off.setAttribute('aria-label', `Disconnect ${agent.name}`);
        row.append(text, off);
        return row;
      }),
    );
    $('#agents-empty').hidden = agents.length > 0;
  }
  async function show(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    card.classList.toggle('has-panel', open);
    if (!open) return;
    try {
      const { agents }: AgentListing = await (
        await request('/api/agents')
      ).json();
      if (alive) draw(agents);
    } catch (error) {
      say(message(error));
    }
  }
  listen(toggle, 'click', () => void show(panel.hidden));
  listen(list, 'click', async (e: MouseEvent) => {
    const off = (e.target as Element).closest<HTMLButtonElement>(
      '[data-agent]',
    );
    if (!off || off.disabled) return;
    const row = off.closest('li')!;
    off.disabled = true;
    say();
    try {
      await request(`/api/agents/${encodeURIComponent(off.dataset.agent!)}`, {
        method: 'DELETE',
      });
    } catch (error) {
      // 404: someone else already disconnected it, so the refresh is enough.
      if ((error as { status?: number }).status !== 404) {
        off.disabled = false;
        return say(message(error));
      }
    }
    if (!alive) return;
    const next = (
      row.nextElementSibling ?? row.previousElementSibling
    )?.querySelector('button')?.dataset.agent;
    row.remove();
    await show(true);
    (
      [...list.querySelectorAll<HTMLElement>('[data-agent]')].find(
        (button) => button.dataset.agent === next,
      ) ?? toggle
    ).focus();
  });
  render();
  return {
    // Entering Settings starts from the resting card.
    reset() {
      if (!form.hidden) expand(false, false);
      void show(false);
      say();
    },
    destroy() {
      alive = false;
      clearSaved();
      events.abort();
    },
  };
}
