import type { Selection } from './selection';
import { gesturePref } from './preferences';
type Swipe = { row: HTMLElement; under: HTMLElement; x: number; limit: number };
type Gesture = {
  id: string;
  pid: number;
  touch: boolean;
  lead: boolean;
  body: boolean;
  x: number;
  y: number;
  at: number;
  mode: 'pending' | 'paint' | 'swipe';
  swipe?: Swipe;
};
export function rowGestures({
  groups,
  selection,
  order = () => [],
  engaged,
  remove,
  draw,
  update,
  signal,
  rowSelector = '.row',
}: {
  groups: HTMLElement;
  selection?: Selection;
  order?: () => string[];
  engaged: (id: string) => boolean;
  remove: (id: string) => void;
  draw: () => void;
  update: (row: HTMLElement) => void;
  signal: AbortSignal;
  rowSelector?: string;
}) {
  let g: Gesture | undefined,
    wheel:
      | { swipe: Swipe; dx: number; timer?: ReturnType<typeof setTimeout> }
      | undefined,
    tap: { id: string; at: number } | undefined,
    eat = false,
    frame = 0,
    settling = false,
    leaving: HTMLElement | undefined,
    dead = false;
  const busy = () => settling || !!wheel || (!!g && g.mode !== 'pending');
  function render() {
    if (dead) return;
    if (!busy()) return draw();
    for (const row of groups.querySelectorAll<HTMLElement>(rowSelector))
      if (row !== leaving) update(row);
  }
  const on = (
    target: EventTarget,
    type: string,
    fn: (e: any) => void,
    passive = true,
  ) => target.addEventListener(type, fn, { signal, passive });
  function startSwipe(row: HTMLElement): Swipe {
    const under = document.createElement('div');
    under.className = 'swipe-under';
    under.setAttribute('aria-hidden', 'true');
    under.innerHTML =
      '<svg class="i" viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg><span>Delete</span>';
    under.style.top = `${row.offsetTop}px`;
    under.style.height = `${row.offsetHeight}px`;
    row.before(under);
    row.classList.add('swiping');
    return { row, under, x: 0, limit: Math.min(160, row.offsetWidth * 0.34) };
  }
  function slide(s: Swipe, dx: number) {
    s.x = Math.min(0, Math.max(-s.limit * 1.6, dx));
    s.row.style.transform = `translateX(${s.x}px)`;
    s.under.classList.toggle('armed', -s.x >= s.limit);
  }
  function finishSwipe(s: Swipe, commit: boolean) {
    const armed = commit && -s.x >= s.limit;
    settling = true;
    if (armed && !dead) {
      leaving = s.row;
      remove(s.row.dataset.id!);
    }
    const finish = () => {
      s.under.remove();
      s.row.style.transform = '';
      s.row.classList.remove('swiping');
      settling = false;
      leaving = undefined;
      render();
    };
    if (s.row.animate) {
      s.row
        .animate(
          [
            { transform: `translateX(${s.x}px)` },
            {
              transform: armed ? 'translateX(-104%)' : 'none',
              opacity: armed ? 0.4 : 1,
            },
          ],
          {
            duration: armed ? 200 : 320,
            easing: armed
              ? 'cubic-bezier(0.32, 0.72, 0, 1)'
              : 'cubic-bezier(0.34, 1.4, 0.64, 1)',
          },
        )
        .finished.then(finish, finish);
    } else finish();
  }
  function paint() {
    if (!g || g.mode !== 'paint') return;
    const rows = [...groups.querySelectorAll<HTMLElement>(rowSelector)];
    let row =
      rows.find((r) => r.getBoundingClientRect().bottom >= g!.at) ??
      rows.at(-1);
    if (row && rows.indexOf(row) > 0 && row.getBoundingClientRect().top > g.at)
      row = rows[rows.indexOf(row) - 1];
    if (row) selection?.dragTo(row.dataset.id!);
  }
  function scrollEdge() {
    if (!g || g.mode !== 'paint') return;
    const top =
        (document.querySelector('.top')?.getBoundingClientRect().bottom ?? 52) +
        (innerWidth <= 860 ? 66 : 0),
      edge = 72;
    const delta =
      g.at > innerHeight - edge
        ? g.at - (innerHeight - edge)
        : g.at < top + edge
          ? g.at - (top + edge)
          : 0;
    if (delta) {
      window.scrollBy(0, delta / 4);
      paint();
    }
    frame = requestAnimationFrame(scrollEdge);
  }
  function startPaint() {
    if (!g || !selection) return;
    g.mode = 'paint';
    selection.beginDrag(g.id, order());
    document.body.classList.add('painting');
    paint();
  }
  function end(commit = false) {
    if (!g) return;
    const old = g;
    g = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    document.body.classList.remove('painting');
    tap =
      commit && old.touch && old.body && old.mode === 'pending'
        ? { id: old.id, at: Date.now() }
        : undefined;
    if (old.mode !== 'pending') {
      eat = true;
      setTimeout(() => {
        eat = false;
      }, 0);
    }
    if (old.mode === 'paint') {
      selection?.endDrag();
      render();
    }
    if (old.swipe) finishSwipe(old.swipe, commit);
  }
  on(groups, 'pointerdown', (e: PointerEvent) => {
    if (gesturePref() !== 'on' || e.button !== 0 || g || wheel || settling)
      return;
    const target = e.target as Element;
    const row = target.closest<HTMLElement>(rowSelector);
    if (!row) return;
    if (
      !selection &&
      e.pointerType === 'mouse' &&
      !target.closest('pre,a,button,textarea,input')
    )
      window.getSelection()?.removeAllRanges();
    if (engaged(row.dataset.id!)) return;
    if (
      !selection &&
      e.pointerType === 'mouse' &&
      (e.target as Element).closest('pre,a')
    )
      return;
    if (!selection && (e.target as Element).closest('button,textarea,input'))
      return;
    g = {
      id: row.dataset.id!,
      pid: e.pointerId,
      touch: e.pointerType === 'touch',
      lead: !!(e.target as Element).closest('.lead'),
      body: !(e.target as Element).closest('.lead, a, button'),
      x: e.clientX,
      y: e.clientY,
      at: e.clientY,
      mode: 'pending',
    };
    if (
      selection &&
      g.touch &&
      g.body &&
      tap?.id === g.id &&
      Date.now() - tap.at < 350
    ) {
      startPaint();
      navigator.vibrate?.(8);
    }
  });
  on(window, 'pointermove', (e: PointerEvent) => {
    if (!g || e.pointerId !== g.pid) return;
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y;
    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < 8) return;
      const sideways = Math.abs(dx) > Math.abs(dy) * 1.2;
      if (!g.lead && sideways && dx < 0) {
        g.mode = 'swipe';
        const row = [...groups.querySelectorAll<HTMLElement>(rowSelector)].find(
          (r) => r.dataset.id === g!.id,
        )!;
        g.swipe = startSwipe(row);
      } else if (
        selection &&
        (g.touch
          ? g.lead && !(sideways && dx > 0 && innerWidth <= 860)
          : g.lead || !sideways)
      )
        startPaint();
      else return end();
    }
    if (!g) return;
    g.at = e.clientY;
    if (g.mode === 'paint') {
      paint();
      if (!frame && Math.hypot(dx, dy) >= 8)
        frame = requestAnimationFrame(scrollEdge);
    }
    if (g.swipe) slide(g.swipe, dx);
  });
  on(window, 'pointerup', (e: PointerEvent) => {
    if (g?.pid === e.pointerId) end(true);
  });
  on(window, 'pointercancel', (e: PointerEvent) => {
    if (g?.pid === e.pointerId) end();
  });
  for (const type of ['touchstart', 'touchmove'])
    on(
      groups,
      type,
      (e: TouchEvent) => {
        if (g && g.mode !== 'pending') e.preventDefault();
      },
      false,
    );
  on(
    groups,
    'contextmenu',
    (e: Event) => {
      if (!g?.touch) return;
      if (!selection && g.mode === 'pending') end();
      else e.preventDefault();
    },
    false,
  );
  if (!selection)
    on(document, 'selectionchange', () => {
      if (g?.mode === 'pending' && window.getSelection()?.toString()) end();
    });
  window.addEventListener(
    'click',
    (e) => {
      if (eat) {
        eat = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true, signal },
  );
  on(
    groups,
    'wheel',
    (e: WheelEvent) => {
      if (
        gesturePref() !== 'on' ||
        g ||
        settling ||
        Math.abs(e.deltaX) <= Math.abs(e.deltaY)
      )
        return;
      if (!wheel) {
        const row = (e.target as Element).closest<HTMLElement>(rowSelector);
        if (!row || engaged(row.dataset.id!) || e.deltaX < 0) return;
        if (!selection) {
          const target = e.target as Element;
          if (target.closest('button,textarea,input')) return;
          const content = target.closest('pre');
          if (content && content.scrollWidth > content.clientWidth) return;
        }
        wheel = { swipe: startSwipe(row), dx: 0 };
      }
      e.preventDefault();
      wheel.dx = Math.min(0, wheel.dx - e.deltaX);
      slide(wheel.swipe, wheel.dx);
      clearTimeout(wheel.timer);
      wheel.timer = setTimeout(() => {
        const old = wheel!;
        wheel = undefined;
        finishSwipe(old.swipe, true);
      }, 140);
    },
    false,
  );
  function cancel() {
    end();
    if (wheel) {
      clearTimeout(wheel.timer);
      const old = wheel;
      wheel = undefined;
      finishSwipe(old.swipe, false);
    }
  }
  return {
    busy,
    render,
    cancel,
    destroy() {
      dead = true;
      end();
      if (wheel) {
        clearTimeout(wheel.timer);
        wheel.swipe.under.remove();
        wheel = undefined;
      }
      cancelAnimationFrame(frame);
    },
  };
}

export function menuDrag({
  app,
  sheet,
  busy,
  show,
  hide,
  opened,
  signal,
}: {
  app: HTMLElement;
  sheet: HTMLElement;
  busy: () => boolean;
  show: () => void;
  hide: () => void;
  opened: () => void;
  signal: AbortSignal;
}) {
  let d:
      | {
          pid: number;
          x: number;
          y: number;
          at: number;
          closing: boolean;
          moving: boolean;
          dx: number;
        }
      | undefined,
    settling = false;
  const zoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
  const syncZoom = () => app.classList.toggle('zoomed', zoomed());
  window.visualViewport?.addEventListener('resize', syncZoom, { signal });
  syncZoom();
  function end(commit = false) {
    const old = d;
    d = undefined;
    if (!old?.moving) return;
    const moved = old.closing ? -old.dx : old.dx,
      flick = moved >= 40 && Date.now() - old.at < 300,
      done = commit && (flick || moved > innerWidth * 0.3),
      shown = done !== old.closing,
      from = sheet.style.transform;
    sheet.style.transform = shown ? '' : 'translateX(-100%)';
    if (shown && done) opened();
    settling = true;
    const finish = () => {
      settling = false;
      if (!signal.aborted && sheet.style.transform) hide();
    };
    if (
      sheet.animate &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      sheet
        .animate(
          [
            { transform: from },
            { transform: shown ? 'none' : 'translateX(-100%)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
        )
        .finished.then(finish, finish);
    else finish();
  }
  app.addEventListener(
    'pointerdown',
    (e) => {
      if (d) return end();
      if (
        gesturePref() !== 'on' ||
        e.pointerType !== 'touch' ||
        innerWidth > 860 ||
        zoomed() ||
        settling ||
        busy() ||
        !e.isPrimary ||
        (e.target as Element).closest('input:not([type=checkbox]),textarea')
      )
        return;
      d = {
        pid: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        at: Date.now(),
        closing: !sheet.hidden,
        moving: false,
        dx: 0,
      };
    },
    { signal },
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!d || e.pointerId !== d.pid) return;
      d.dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moving) {
        if (Math.hypot(d.dx, dy) < 8) return;
        if (
          Math.abs(d.dx) <= Math.abs(dy) * 1.2 ||
          d.dx < 0 !== d.closing ||
          busy() ||
          (!d.closing && window.getSelection()?.toString())
        ) {
          d = undefined;
          return;
        }
        d.moving = true;
        app.setPointerCapture?.(d.pid);
        if (!d.closing) show();
      }
      const x = Math.min(0, d.closing ? d.dx : d.dx - innerWidth);
      sheet.style.transform = `translateX(${x}px)`;
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel'] as const)
    window.addEventListener(
      type,
      (e) => {
        if (e.pointerId === d?.pid) end(type === 'pointerup');
      },
      { signal },
    );
}
