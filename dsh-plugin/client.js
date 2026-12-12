window.__ModuleLoader__.load({
  id: '@local/vee-live-panel',
  factory(require) {
    const { createElement: h, useCallback, useEffect, useId, useRef, useState } = require('react');
    let createPortal = null;
    try { createPortal = require('react-dom')?.createPortal || null; } catch {}

    const title = { en: 'Watch Vee screen', id: 'Tonton layar Vee', zh: '观看 Vee 屏幕' };
    const strings = {
      dockScreen: { en: 'Screen', id: 'Layar', zh: '屏幕' },
      dockTakeover: { en: 'Take over', id: 'Ambil', zh: '接管' },
      dockRelease: { en: 'Release', id: 'Lepas', zh: '交还' },
      openTab: { en: 'Open in new tab', id: 'Buka tab baru', zh: '在新标签页打开' },
      close: { en: 'Close', id: 'Tutup', zh: '关闭' },
      reconnect: { en: 'Reconnect', id: 'Sambung ulang', zh: '重新连接' },
      loading: { en: 'Connecting to Vee…', id: 'Menghubungkan ke Vee…', zh: '正在连接 Vee…' },
      retry: { en: 'Screen unavailable. Retrying…', id: 'Layar belum tersedia. Mencoba lagi…', zh: '屏幕暂不可用，正在重试…' },
      stale: { en: 'Last available frame · Reconnecting…', id: 'Tampilan terakhir · Menghubungkan ulang…', zh: '上一帧 · 正在重新连接…' },
      expired: { en: 'Refresh DSH and sign in again to watch.', id: 'Muat ulang DSH dan masuk lagi untuk menonton.', zh: '请刷新 DSH 并重新登录以观看。' },
      instabox: { en: 'Instabox desktop', id: 'Desktop Instabox', zh: 'Instabox 桌面' },
      vps: { en: 'Backup VPS desktop', id: 'Desktop cadangan VPS', zh: '备用 VPS 桌面' },
      agentWorking: { en: 'Agent is working on the desktop', id: 'Agen sedang mengerjakan desktop', zh: '智能体正在操作桌面' },
      agentIdle: { en: 'Desktop is free', id: 'Desktop sedang bebas', zh: '桌面空闲' },
      userHolding: { en: 'You have control · agent paused', id: 'Kamu yang mengendalikan · agen dijeda', zh: '你正在控制 · 智能体已暂停' },
      takeover: { en: 'Take over', id: 'Ambil alih', zh: '接管' },
      release: { en: 'Hand back', id: 'Kembalikan', zh: '交还给智能体' },
      hintTakeover: { en: 'Taking over pauses the agent until you hand control back.', id: 'Ambil alih menjeda agen sampai kamu mengembalikan kendali.', zh: '接管后智能体将被暂停，直到你交还控制权。' },
      hintMine: { en: 'You hold control. Tap or type directly in the live screen.', id: 'Kamu memegang kendali. Ketuk atau ketik langsung di layar live.', zh: '你正在控制桌面，可直接点击和输入。' },
      expires: { en: 'Auto-return in ~', id: 'Kembali otomatis ~', zh: '自动交还剩余约 ' },
      minutes: { en: 'min', id: 'mnt', zh: '分钟' },
      live: { en: 'Interactive · tap screen directly', id: 'Interaktif · ketuk layar langsung', zh: '可交互 · 直接点击屏幕' },
      liveViewOnly: { en: 'View only · press Take over to control', id: 'Hanya tonton · tekan Ambil alih untuk kontrol', zh: '仅观看 · 按接管即可控制' },
      lockedBadge: { en: 'View only', id: 'Mode tonton', zh: '仅观看' },
      viewOnly: { en: 'View only · auto refresh', id: 'Hanya lihat · refresh otomatis', zh: '仅观看 · 自动刷新' },
    };

    const edge = '1px solid var(--dsw-alias-border-default, rgba(128,128,128,0.35))';
    const LIVE_URL = '/vee-live/';
    const controlUrl = '/api/vee-live-panel/control';

    const tapSafe = {
      cursor: 'pointer',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      touchAction: 'manipulation',
      WebkitTapHighlightColor: 'transparent',
      pointerEvents: 'auto',
    };

    const dockBtn = {
      ...tapSafe,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      font: 'inherit',
      fontSize: 11,
      lineHeight: 1,
      color: 'inherit',
      background: 'var(--dsw-alias-bg-subtle, rgba(128,128,128,0.14))',
      border: edge,
      borderRadius: 999,
      padding: '0 7px',
      height: 22,
      minHeight: 22,
      whiteSpace: 'nowrap',
      flexShrink: 0,
      boxSizing: 'border-box',
    };

    const modalBtn = {
      ...tapSafe,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      font: 'inherit',
      fontSize: 12,
      lineHeight: 1.1,
      color: 'inherit',
      background: 'var(--dsw-alias-bg-subtle, rgba(128,128,128,0.14))',
      border: edge,
      borderRadius: 8,
      padding: '5px 9px',
      minHeight: 32,
      whiteSpace: 'nowrap',
      textDecoration: 'none',
      boxSizing: 'border-box',
    };

    function useControl() {
      const [control, setControl] = useState(null);
      const [busy, setBusy] = useState(false);
      const mounted = useRef(true);
      const refresh = useCallback(async () => {
        try {
          const response = await fetch(controlUrl, { cache: 'no-store', credentials: 'same-origin' });
          if (!response.ok) return;
          const next = await response.json();
          if (mounted.current) setControl(next);
        } catch {}
      }, []);
      const setOwner = useCallback(async (owner) => {
        setBusy(true);
        try {
          const response = await fetch(controlUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ owner }),
          });
          if (!response.ok) throw new Error();
          const next = await response.json();
          if (mounted.current) setControl(next);
        } catch {
          if (mounted.current) refresh();
        }
        if (mounted.current) setBusy(false);
      }, [refresh]);
      useEffect(() => {
        mounted.current = true;
        refresh();
        const timer = setInterval(refresh, 4000);
        return () => { mounted.current = false; clearInterval(timer); };
      }, [refresh]);
      return { control, busy, refresh, setOwner };
    }

    function Viewer({ t, id }) {
      const [frame, setFrame] = useState(null);
      const [state, setState] = useState('loading');
      useEffect(() => {
        let stopped = false;
        let timer;
        let latest;
        let controller;
        const run = async () => {
          controller = new AbortController();
          const deadline = setTimeout(() => controller.abort(), 35_000);
          let delay = 800;
          try {
            const response = await fetch(new URL('/api/vee-live-panel/frame', window.location.origin), {
              cache: 'no-store',
              credentials: 'same-origin',
              signal: controller.signal,
            });
            if (stopped) return;
            if (response.status === 401 || response.status === 403) {
              if (latest) URL.revokeObjectURL(latest);
              latest = undefined; setFrame(null); setState('expired'); return;
            }
            if (!response.ok || response.headers.get('content-type') !== 'image/png') throw new Error();
            const blob = await response.blob();
            if (stopped) return;
            const next = URL.createObjectURL(blob);
            try { const image = new Image(); image.src = next; await image.decode(); }
            catch (error) { URL.revokeObjectURL(next); throw error; }
            if (stopped) { URL.revokeObjectURL(next); return; }
            const previous = latest;
            latest = next;
            setFrame({ url: latest, backend: response.headers.get('x-vee-backend') });
            setState('view');
            if (previous) URL.revokeObjectURL(previous);
          } catch {
            if (stopped) return;
            setState(latest ? 'stale' : 'retry'); delay = 2500;
          } finally { clearTimeout(deadline); }
          if (!stopped) timer = setTimeout(run, delay);
        };
        run();
        return () => { stopped = true; clearTimeout(timer); controller?.abort(); if (latest) URL.revokeObjectURL(latest); };
      }, []);

      return h('div', { id, style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
        h('div', { role: 'status', style: { fontSize: 11, opacity: 0.85, padding: '2px 0 4px', flexShrink: 0 } },
          t(strings[state]) + (frame && state === 'view' && ['vps', 'instabox'].includes(frame.backend) ? ' · ' + t(strings[frame.backend]) : '')),
        h('div', { style: { flex: 1, minHeight: 0, border: edge, borderRadius: 6, overflow: 'hidden', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
          frame && h('img', { src: frame.url, alt: t(title), style: { display: 'block', width: '100%', height: '100%', objectFit: 'contain' } })));
    }

    function Screen({ t, id, mode, setMode, mine, busy, onTakeover }) {
      const iframeRef = useRef(null);
      const syncOwnerToIframe = useCallback(() => {
        try {
          iframeRef.current?.contentWindow?.postMessage(
            { type: 'veeControlState', owner: mine ? 'user' : 'agent' },
            window.location.origin,
          );
        } catch {}
      }, [mine]);

      useEffect(() => {
        if (mode === 'live') syncOwnerToIframe();
      }, [mode, syncOwnerToIframe]);

      const tab = (name, label) => h('button', {
        type: 'button',
        onClick: (e) => { e.stopPropagation(); setMode(name); },
        'aria-pressed': mode === name,
        style: {
          ...modalBtn,
          minHeight: 28,
          padding: '3px 9px',
          fontSize: 11,
          fontWeight: mode === name ? 600 : 400,
          opacity: mode === name ? 1 : 0.72,
          borderColor: mode === name ? 'var(--dsw-alias-border-strong, currentColor)' : undefined,
        },
      }, label);

      return h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 6 } },
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, flexShrink: 0 } },
          tab('live', 'Live'),
          tab('frame', 'Frame'),
          h('span', { style: { fontSize: 11, opacity: 0.78 } }, mode === 'live' ? (mine ? t(strings.live) : t(strings.liveViewOnly)) : t(strings.viewOnly))),
        mode === 'live'
          ? h('div', { style: { flex: 1, minHeight: 240, border: edge, borderRadius: 6, overflow: 'hidden', background: '#000', position: 'relative', touchAction: 'none' } },
            h('iframe', {
              ref: iframeRef,
              src: LIVE_URL,
              title: 'Vee desktop',
              referrerPolicy: 'same-origin',
              allow: 'fullscreen; clipboard-read; clipboard-write; autoplay',
              onLoad: syncOwnerToIframe,
              style: { display: 'block', width: '100%', height: '100%', border: 0, touchAction: 'none', pointerEvents: 'auto' },
            }),
            !mine && h('div', {
              role: 'region',
              'aria-label': t(strings.liveViewOnly),
              style: {
                position: 'absolute',
                inset: 0,
                zIndex: 5,
                background: 'transparent',
                pointerEvents: 'none',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                padding: 10,
              },
            },
              h('div', {
                onClick: (e) => e.stopPropagation(),
                onPointerDown: (e) => e.stopPropagation(),
                onTouchStart: (e) => e.stopPropagation(),
                style: {
                  pointerEvents: 'auto',
                  touchAction: 'manipulation',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 10px',
                  borderRadius: 999,
                  background: 'rgba(15, 23, 42, 0.88)',
                  border: '1px solid rgba(255, 255, 255, 0.18)',
                  color: '#f8fafc',
                  fontSize: 11.5,
                  fontWeight: 600,
                  boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
                },
              },
                h('span', null, `🔒 ${t(strings.lockedBadge)}`),
                h('button', {
                  type: 'button',
                  disabled: busy,
                  onClick: (e) => { e.stopPropagation(); onTakeover(); },
                  style: {
                    ...tapSafe,
                    border: '1px solid rgba(251, 146, 60, 0.8)',
                    background: 'rgba(194, 65, 12, 0.88)',
                    color: '#ffffff',
                    borderRadius: 999,
                    padding: '4px 10px',
                    fontSize: 11,
                    fontWeight: 600,
                    lineHeight: 1.2,
                  },
                }, t(strings.takeover)))))
          : h(Viewer, { t, id }));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = (value) => ctx.locale.resolveText(value);

        function Panel() {
          const [open, setOpen] = useState(false);
          const [mode, setMode] = useState('live');
          const [generation, reconnect] = useState(0);
          const dialog = useRef(null);
          const id = useId();
          const { control, busy, setOwner } = useControl();
          const mine = control?.owner === 'user';
          const active = Boolean(control?.agentActive);
          const stateLabel = control === null ? t(title) : mine ? t(strings.userHolding) : active ? t(strings.agentWorking) : t(strings.agentIdle);
          const minutesLeft = mine && Number.isFinite(control?.holdSeconds) ? Math.max(0, Math.round(control.holdSeconds / 60)) : null;
          const dotColor = mine ? '#c2410c' : active ? '#15803d' : 'var(--dsw-alias-label-secondary, #888)';

          const openModal = useCallback((e) => {
            e?.stopPropagation?.();
            setOpen(true);
          }, []);

          const closeModal = useCallback((e) => {
            e?.stopPropagation?.();
            setOpen(false);
          }, []);

          const toggle = useCallback((e) => {
            e?.stopPropagation?.();
            setOwner(mine ? 'agent' : 'user');
          }, [mine, setOwner]);

          useEffect(() => {
            if (createPortal) {
              if (!open) return;
              const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
              window.addEventListener('keydown', onKey);
              return () => window.removeEventListener('keydown', onKey);
            }
            const node = dialog.current;
            if (!node) return;
            if (open) {
              if (!node.open) {
                try { node.showModal(); } catch { try { node.show?.(); } catch {} }
              }
            } else if (node.open) {
              try { node.close(); } catch {}
            }
          }, [open]);

          const modalInner = h('div', {
            onClick: (e) => e.stopPropagation(),
            style: {
              boxSizing: 'border-box',
              width: 'min(calc(100vw - 16px), 960px)',
              height: 'min(calc(100dvh - 16px), 760px)',
              maxHeight: 'calc(100dvh - 16px)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: 10,
              border: edge,
              borderRadius: 12,
              background: 'var(--dsw-alias-card-fill, Canvas)',
              color: 'var(--dsw-alias-label-primary, CanvasText)',
              boxShadow: 'var(--dsw-elevation-prominent, 0 12px 32px rgba(0,0,0,0.45))',
              overflow: 'hidden',
              overscrollBehavior: 'contain',
            },
          },
            h('header', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, flexShrink: 0 } },
              h('span', { role: 'img', 'aria-label': stateLabel, style: { width: 8, height: 8, borderRadius: '50%', flex: 'none', background: dotColor } }),
              h('strong', { id: `${id}-title`, style: { marginInlineEnd: 'auto', fontSize: 13 } }, t(title)),
              control && h('button', {
                type: 'button',
                disabled: busy,
                onClick: toggle,
                style: { ...modalBtn, fontWeight: 600, borderColor: mine ? '#c2410c' : undefined, background: mine ? 'rgba(194,65,12,0.16)' : modalBtn.background },
              }, mine ? t(strings.release) : t(strings.takeover)),
              h('button', {
                type: 'button',
                title: t(strings.reconnect),
                'aria-label': t(strings.reconnect),
                onClick: (e) => { e.stopPropagation(); reconnect((n) => n + 1); },
                style: modalBtn,
              }, '↻'),
              h('a', {
                href: LIVE_URL,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: t(strings.openTab),
                'aria-label': t(strings.openTab),
                onClick: (e) => e.stopPropagation(),
                style: modalBtn,
              }, '↗'),
              h('button', {
                type: 'button',
                'aria-label': t(strings.close),
                onClick: closeModal,
                style: { ...modalBtn, minWidth: 32, fontSize: 16, padding: '2px 8px' },
              }, '×')),
            h('div', { style: { fontSize: 11, lineHeight: 1.3, opacity: 0.88, color: mine ? '#ea580c' : undefined, flexShrink: 0 } },
              stateLabel,
              ' · ',
              mine ? t(strings.hintMine) : t(strings.hintTakeover),
              mine && minutesLeft !== null ? ` (${t(strings.expires)}${minutesLeft} ${t(strings.minutes)})` : ''),
            open && h(Screen, { key: generation, t, id: `${id}-screen`, mode, setMode, mine, busy, onTakeover: () => setOwner('user') }));

          const modalNode = createPortal
            ? (open && typeof document !== 'undefined' && createPortal(
              h('div', {
                id,
                role: 'dialog',
                'aria-modal': 'true',
                'aria-labelledby': `${id}-title`,
                onClick: closeModal,
                style: {
                  position: 'fixed',
                  inset: 0,
                  zIndex: 2147483646,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 8,
                  background: 'rgba(0,0,0,0.6)',
                  overscrollBehavior: 'contain',
                  pointerEvents: 'auto',
                },
              }, modalInner),
              document.body))
            : h('dialog', {
              id,
              ref: dialog,
              className: 'vee-screen-modal',
              'aria-labelledby': `${id}-title`,
              onClose: () => setOpen(false),
              onCancel: (e) => { e.preventDefault(); setOpen(false); },
              onClick: (e) => { if (e.target === dialog.current) setOpen(false); },
              style: {
                boxSizing: 'border-box',
                margin: 'auto',
                padding: 0,
                border: 'none',
                background: 'transparent',
                maxWidth: 'none',
                maxHeight: 'none',
                overflow: 'visible',
              },
            }, modalInner);

          return h('section', {
            'aria-label': t(title),
            'aria-live': 'polite',
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              flexWrap: 'nowrap',
              gap: 4,
              padding: 0,
              margin: 0,
              maxWidth: '100%',
              minWidth: 0,
              lineHeight: 1,
              position: 'relative',
              zIndex: 2,
              pointerEvents: 'auto',
            },
          },
            h('button', {
              type: 'button',
              title: stateLabel,
              'aria-label': `${t(title)} (${stateLabel})`,
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              'aria-controls': id,
              onClick: openModal,
              style: dockBtn,
            },
              h('span', { 'aria-hidden': 'true', style: { width: 6, height: 6, borderRadius: '50%', flex: 'none', background: dotColor } }),
              t(strings.dockScreen)),
            control && h('button', {
              type: 'button',
              disabled: busy,
              title: mine ? t(strings.release) : t(strings.takeover),
              onClick: toggle,
              style: {
                ...dockBtn,
                fontWeight: 600,
                borderColor: mine ? '#c2410c' : 'var(--dsw-alias-border-strong, rgba(128,128,128,0.5))',
                background: mine ? 'rgba(194,65,12,0.18)' : dockBtn.background,
              },
            }, mine ? t(strings.dockRelease) : t(strings.dockTakeover)),
            !createPortal && h('style', null, '.vee-screen-modal::backdrop{background:rgba(0,0,0,0.62)}'),
            modalNode);
        }

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({ name: 'conversation.composer.dock', id: 'vee-live-panel', order: 4 }, Panel));
      },
    };
  },
});
