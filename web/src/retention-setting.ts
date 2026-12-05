import type { Request } from './request';
// The Settings retention picker: its duration menu, the save with the 409 deleteCount confirmation, and the saving and saved states.
export function createRetentionSetting(
  root: HTMLElement,
  request: Request,
  {
    current,
    onSaved,
    visible,
  }: {
    // The saved policy from the latest listing; undefined until the first one loads.
    current: () => number | undefined;
    // After a successful save: record the new policy and refresh the listing.
    onSaved: (days: number) => Promise<void>;
    // Whether Settings is on screen, for the short saved cue.
    visible: () => boolean;
  },
) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
    root.querySelector<T>(s)!;
  const events = new AbortController();
  const listen = (
    target: EventTarget,
    name: string,
    fn: (event: any) => void,
  ) => target.addEventListener(name, fn, { signal: events.signal });
  let alive = true;
  const retentionDays = $<HTMLButtonElement>('#retention-days'),
    retentionOptions = $('#retention-options'),
    retentionSave = $<HTMLButtonElement>('#retention-save'),
    retentionDialog = $<HTMLDialogElement>('#retention-confirm');
  const retentionPicker = retentionDays.parentElement!;
  const retentionChoices = Array.from(
    retentionOptions.querySelectorAll<HTMLButtonElement>('button'),
  );
  let retentionSaving = false;
  let retentionSavedTimer: ReturnType<typeof setTimeout> | undefined;
  function clearRetentionSaved() {
    clearTimeout(retentionSavedTimer);
    retentionSavedTimer = undefined;
    retentionSave.classList.remove('is-saved');
  }
  let retentionProposal: { days: number; count: number } | undefined;
  function closeRetention() {
    retentionProposal = undefined;
    if (retentionDialog.open) retentionDialog.close();
    (retentionSave.disabled ? retentionDays : retentionSave).focus();
  }
  function renderRetention() {
    $('#retention-value').textContent =
      `${retentionDays.value} ${retentionDays.value === '1' ? 'day' : 'days'}`;
    for (const option of retentionChoices) {
      option.setAttribute(
        'aria-selected',
        String(option.value === retentionDays.value),
      );
      option.disabled = retentionSaving;
    }
    if (retentionSaving) closeRetentionMenu();
    retentionDays.disabled = retentionSaving || current() === undefined;
    retentionSave.disabled =
      retentionDays.disabled || Number(retentionDays.value) === current();
    retentionSave.setAttribute('aria-busy', String(retentionSaving));
    retentionSave.setAttribute(
      'aria-label',
      retentionSaving ? 'Saving retention…' : 'Save retention',
    );
    retentionSave
      .querySelector('.i')!
      .toggleAttribute('hidden', retentionSaving);
    retentionSave
      .querySelector('.spin')!
      .toggleAttribute('hidden', !retentionSaving);
  }
  function closeRetentionMenu(focus = false) {
    retentionOptions.hidden = true;
    retentionDays.setAttribute('aria-expanded', 'false');
    if (focus) retentionDays.focus();
  }
  function openRetentionMenu() {
    if (retentionDays.disabled) return;
    retentionOptions.hidden = false;
    retentionDays.setAttribute('aria-expanded', 'true');
    positionRetentionMenu();
    retentionChoices
      .find((option) => option.value === retentionDays.value)!
      .focus();
  }
  function positionRetentionMenu() {
    const bounds = retentionDays.getBoundingClientRect(),
      below = Math.max(0, innerHeight - bounds.bottom - 16),
      above = Math.max(0, bounds.top - 16),
      up =
        below < Math.min(retentionOptions.scrollHeight, innerHeight / 2, 300) &&
        above > below;
    retentionOptions.classList.toggle('above', up);
    retentionOptions.style.setProperty(
      '--retention-room',
      `${Math.max(1, up ? above : below)}px`,
    );
  }
  listen(window, 'resize', () => {
    if (!retentionOptions.hidden) positionRetentionMenu();
  });
  listen(window, 'scroll', () => {
    if (!retentionOptions.hidden) positionRetentionMenu();
  });
  listen(retentionDays, 'click', () => {
    if (!retentionOptions.hidden) return closeRetentionMenu();
    openRetentionMenu();
  });
  listen(retentionPicker, 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !retentionOptions.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeRetentionMenu(true);
    } else if (e.key === 'Tab' && !retentionOptions.hidden) {
      closeRetentionMenu(true);
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      if (retentionOptions.hidden) return openRetentionMenu();
      const focused = retentionChoices.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      const index =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? retentionChoices.length - 1
            : (focused +
                (e.key === 'ArrowDown' ? 1 : -1) +
                retentionChoices.length) %
              retentionChoices.length;
      retentionChoices[index].focus();
    }
  });
  for (const option of retentionChoices)
    listen(option, 'click', () => {
      if (retentionSaving) return;
      if (option.value !== retentionDays.value) {
        clearRetentionSaved();
        if (retentionDialog.open) closeRetention();
        retentionProposal = undefined;
        retentionDays.value = option.value;
        $('#retention-status').textContent = '';
        renderRetention();
      }
      closeRetentionMenu(true);
    });
  listen(document, 'pointerdown', (e: PointerEvent) => {
    if (!retentionPicker.contains(e.target as Node)) closeRetentionMenu();
  });
  listen(retentionPicker, 'focusout', (e: FocusEvent) => {
    if (e.relatedTarget && !retentionPicker.contains(e.relatedTarget as Node))
      closeRetentionMenu();
  });
  async function saveRetention(days: number, confirmDeletes = 0) {
    if (
      retentionSaving ||
      retentionDays.disabled ||
      (!confirmDeletes && days === current())
    )
      return;
    clearRetentionSaved();
    retentionSaving = true;
    renderRetention();
    $('#retention-status').textContent = '';
    let saved = false;
    try {
      const result = await (
        await request('/api/settings', {
          method: 'PUT',
          body: { retentionDays: days, confirmDeletes },
        })
      ).json();
      if (!alive) return;
      retentionDays.value = String(result.retentionDays);
      await onSaved(result.retentionDays);
      saved = true;
    } catch (error) {
      if (!alive) return;
      const conflict = error as Error & {
        status?: number;
        body?: { deleteCount?: number };
      };
      const deleteCount = conflict.body?.deleteCount;
      if (
        conflict.status === 409 &&
        Number.isSafeInteger(deleteCount) &&
        deleteCount! > 0
      ) {
        retentionProposal = { days, count: deleteCount! };
        $('#retention-title').textContent =
          `Change to ${days} ${days === 1 ? 'day' : 'days'}?`;
        $('#retention-note').textContent =
          `${deleteCount} ${deleteCount === 1 ? 'item will' : 'items will'} be permanently deleted. Files on your devices are unchanged.`;
        retentionDialog.showModal();
        $('#retention-cancel').focus();
      } else $('#retention-status').textContent = conflict.message;
    } finally {
      retentionSaving = false;
      if (alive) {
        renderRetention();
        if (saved && retentionSave.disabled && visible()) {
          retentionSave.classList.add('is-saved');
          retentionSavedTimer = setTimeout(clearRetentionSaved, 900);
        }
        if (
          !retentionDialog.open &&
          (document.activeElement === document.body ||
            (document.activeElement === retentionSave &&
              retentionSave.disabled))
        )
          (retentionSave.disabled ? retentionDays : retentionSave).focus();
      }
    }
  }
  listen($('#retention-form'), 'submit', (e: SubmitEvent) => {
    e.preventDefault();
    void saveRetention(Number(retentionDays.value));
  });
  listen($('#retention-cancel'), 'click', closeRetention);
  listen(retentionDialog, 'cancel', (e: Event) => {
    e.preventDefault();
    closeRetention();
  });
  listen($('#retention-apply'), 'click', () => {
    if (!retentionDialog.open || !retentionProposal) return;
    const { days, count } = retentionProposal;
    closeRetention();
    void saveRetention(days, count);
  });
  return {
    // Whether a key event's target is the picker, so the dashboard's shortcuts leave it alone.
    owns: (target: Node) => retentionPicker.contains(target),
    // While the menu is open it takes every key, and Escape closes it. Returns whether it took this one.
    takesKey(e: KeyboardEvent) {
      if (retentionOptions.hidden) return false;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRetentionMenu(true);
      }
      return true;
    },
    saving: () => retentionSaving,
    // A listing replaced the saved policy (`previous` was the one before it): the draft follows it unless it differed from the old one.
    listed(previous: number | undefined) {
      const retentionChanged =
        previous !== undefined && Number(retentionDays.value) !== previous;
      if (!retentionChanged && !retentionSaving)
        retentionDays.value = String(current() ?? 30);
      renderRetention();
    },
    // Opening Settings discards the draft and any confirmation for the saved policy.
    reset() {
      retentionDays.value = String(current() ?? 30);
      retentionProposal = undefined;
      if (retentionDialog.open) retentionDialog.close();
      $('#retention-status').textContent = '';
      renderRetention();
    },
    leave() {
      closeRetentionMenu();
      clearRetentionSaved();
    },
    destroy() {
      alive = false;
      events.abort();
      clearRetentionSaved();
    },
  };
}
