import { autoUpdate, offset, size } from '@floating-ui/dom';
import { useFloating } from 'solid-floating-ui';
import { createEffect, createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import { type JSX } from 'solid-js/jsx-runtime';
import { Portal } from 'solid-js/web';
import { css } from 'solid-styled-components';

import { cacheNoArgs } from '@/providers/decorators';

import { Panel } from './Panel';

const itemStyle = cacheNoArgs(
  () => css`
    position: relative;

    -webkit-app-region: no-drag;
    min-height: 32px;
    height: 32px;

    display: grid;
    grid-template-columns: 32px 1fr auto minmax(32px, auto);
    justify-content: flex-start;
    align-items: center;

    border-radius: 4px;
    cursor: pointer;
    box-sizing: border-box;
    user-select: none;
    -webkit-user-drag: none;

    transition: background-color 100ms ease;

    &:hover {
      background-color: rgba(255, 255, 255, 0.1);
    }

    &:active {
      background-color: rgba(255, 255, 255, 0.2);
    }

    &[data-selected='true'] {
      background-color: rgba(255, 255, 255, 0.2);
    }

    & * {
      box-sizing: border-box;
    }
  `,
);

const itemIconStyle = cacheNoArgs(
  () => css`
    height: 32px;
    padding: 4px;
    color: white;
  `,
);

const itemLabelStyle = cacheNoArgs(
  () => css`
    font-size: 12px;
    color: white;
  `,
);

const itemChipStyle = cacheNoArgs(
  () => css`
    display: flex;
    justify-content: center;
    align-items: center;

    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    margin-left: 8px;

    border-radius: 4px;
    background-color: rgba(255, 255, 255, 0.2);
    color: #f1f1f1;
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
  `,
);

const toolTipStyle = cacheNoArgs(
  () => css`
    min-width: 32px;
    width: 100%;
    height: 100%;

    padding: 4px;

    max-width: calc(var(--max-width, 100%) - 8px);
    max-height: calc(var(--max-height, 100%) - 8px);

    border-radius: 4px;
    background-color: rgba(25, 25, 25, 0.8);
    color: #f1f1f1;
    font-size: 10px;
  `,
);

const popupStyle = cacheNoArgs(
  () => css`
    position: fixed;
    top: var(--offset-y, 0);
    left: var(--offset-x, 0);

    max-width: var(--max-width, 100%);
    max-height: var(--max-height, 100%);

    z-index: 100000000;
    pointer-events: none;
  `,
);

type BasePanelItemProps = {
  name: string;
  disabled?: boolean;
  label?: string;
  chip?: string;
  toolTip?: string;
  commandId?: number;
  menuPath?: string;
};
type NormalPanelItemProps = BasePanelItemProps & {
  type: 'normal';
  onClick?: () => void;
};
type SubmenuItemProps = BasePanelItemProps & {
  type: 'submenu';
  level: string[];
  pluginSwitch?: { checked: boolean; refresh: () => void };
  children: JSX.Element;
};
type RadioPanelItemProps = BasePanelItemProps & {
  type: 'radio';
  checked: boolean;
  onChange?: (checked: boolean) => void;
};
type CheckboxPanelItemProps = BasePanelItemProps & {
  type: 'checkbox';
  checked: boolean;
  onChange?: (checked: boolean) => void;
};
export type PanelItemProps =
  | NormalPanelItemProps
  | SubmenuItemProps
  | RadioPanelItemProps
  | CheckboxPanelItemProps;
export const PanelItem = (props: PanelItemProps) => {
  const [open, setOpen] = createSignal(false);
  const [toolTipOpen, setToolTipOpen] = createSignal(false);
  const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let tooltipTimer: ReturnType<typeof setTimeout> | undefined;

  const clearTimers = () => {
    clearTimeout(hoverTimer);
    clearTimeout(closeTimer);
    clearTimeout(tooltipTimer);
    closeTimer = undefined;
  };
  const closeSoon = () => {
    if (closeTimer !== undefined) return;
    closeTimer = setTimeout(() => {
      closeTimer = undefined;
      setOpen(false);
    }, 180);
  };
  const handleHover = () => {
    clearTimeout(closeTimer);
    closeTimer = undefined;
    if (props.toolTip) tooltipTimer = setTimeout(() => setToolTipOpen(true), 280);
    if (props.type === 'submenu' && !props.disabled && !open()) {
      hoverTimer = setTimeout(() => {
        setToolTipOpen(false);
        setOpen(true);
      }, 100);
    }
  };
  const handleLeave = () => {
    clearTimeout(hoverTimer);
    clearTimeout(tooltipTimer);
    setToolTipOpen(false);
    if (open()) closeSoon();
  };
  // Only an open submenu tracks transitions into its portal or descendants.
  // Never leave document mousemove handlers behind after closing a panel.
  createEffect(() => {
    if (!open() || props.type !== 'submenu') return;
    const level = props.level.join('/');
    const onPointerOver = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const panelLevel = target.closest<HTMLElement>('ul[data-level]')?.dataset.level;
      if (anchor()?.contains(target) || panelLevel === level || panelLevel?.startsWith(level + '/')) {
        clearTimeout(closeTimer);
        closeTimer = undefined;
      } else {
        closeSoon();
      }
    };
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    onCleanup(() => {
      document.removeEventListener('pointerover', onPointerOver);
      clearTimeout(closeTimer);
      closeTimer = undefined;
    });
  });
  onCleanup(clearTimers);

  const switchInfo = () => props.type === 'submenu' ? props.pluginSwitch : undefined;
  const handleClick = async (event: MouseEvent) => {
    if (props.disabled) return;
    // Les entrées avec une flèche doivent aussi s'ouvrir au clic :
    // le survol seul ne fonctionne pas toujours dans une fenêtre Electron.
    event.stopPropagation();
    if (props.type === 'submenu') {
      clearTimers();
      setToolTipOpen(false);
      const toggle = switchInfo();
      if (toggle) {
        setOpen(false);
        if (props.menuPath && await window.ipcRenderer.invoke('peard:menu-event', props.menuPath)) {
          toggle.refresh();
        }
        return;
      }
      setOpen(!open());
      return;
    }
    // Explicit path comes from get-menu and always identifies this entry,
    // even if Electron omits commandId from the JSON menu.
    if (!props.menuPath) return;
    const succeeded = await window.ipcRenderer.invoke('peard:menu-event', props.menuPath);
    if (!succeeded) return;
    if (props.type === 'radio') {
      props.onChange?.(!props.checked);
    } else if (props.type === 'checkbox') {
      props.onChange?.(!props.checked);
    } else if (props.type === 'normal') {
      props.onClick?.();
    }
  };

  return (
    <li
      class={itemStyle()}
      data-selected={open()}
      data-menu-path={props.menuPath}
      aria-disabled={props.disabled}
      style={props.disabled ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
      onClick={handleClick}
      onMouseEnter={handleHover}
      onMouseLeave={handleLeave}
      ref={setAnchor}
    >
      <Switch fallback={<div class={itemIconStyle()} />}>
        <Match when={(props.type === 'checkbox' && props.checked) || switchInfo()?.checked}>
          <svg
            class={itemIconStyle()}
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.5"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M0 0h24v24H0z" fill="none" stroke="none" />
            <path d="M5 12l5 5l10 -10" />
          </svg>
        </Match>
        <Match when={props.type === 'radio' && props.checked}>
          <svg
            class={itemIconStyle()}
            style={{ padding: '6px' }}
            viewBox="0 0 20 20"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M10,5 C7.2,5 5,7.2 5,10 C5,12.8 7.2,15 10,15 C12.8,15 15,12.8 15,10 C15,7.2 12.8,5 10,5 L10,5 Z M10,0 C4.5,0 0,4.5 0,10 C0,15.5 4.5,20 10,20 C15.5,20 20,15.5 20,10 C20,4.5 15.5,0 10,0 L10,0 Z M10,18 C5.6,18 2,14.4 2,10 C2,5.6 5.6,2 10,2 C14.4,2 18,5.6 18,10 C18,14.4 14.4,18 10,18 L10,18 Z"
              fill="currentColor"
            />
          </svg>
        </Match>
        <Match when={props.type === 'radio' && !props.checked}>
          <svg
            class={itemIconStyle()}
            style={{ padding: '6px' }}
            viewBox="0 0 20 20"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M10,0 C4.5,0 0,4.5 0,10 C0,15.5 4.5,20 10,20 C15.5,20 20,15.5 20,10 C20,4.5 15.5,0 10,0 L10,0 Z M10,18 C5.6,18 2,14.4 2,10 C2,5.6 5.6,2 10,2 C14.4,2 18,5.6 18,10 C18,14.4 14.4,18 10,18 L10,18 Z"
              fill="currentColor"
            />
          </svg>
        </Match>
      </Switch>
      <span class={itemLabelStyle()}>{props.name}</span>
      <Show fallback={<div />} when={props.chip}>
        <span class={itemChipStyle()}>{props.chip}</span>
      </Show>
      <Show when={props.type === 'submenu'}>
        <button
          type="button"
          aria-label={props.name + ' · Réglages'}
          aria-expanded={open()}
          disabled={props.disabled}
          style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', height: '32px', width: '32px' }}
          onClick={(event) => {
            event.stopPropagation();
            clearTimers();
            setToolTipOpen(false);
            setOpen(true);
          }}
        >
        <svg
          class={itemIconStyle()}
          fill="none"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.5"
          viewBox="0 0 24 24"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M0 0h24v24H0z" fill="none" stroke="none" />
          <polyline points="9 6 15 12 9 18" />
        </svg>
        </button>
        <Panel
          anchor={anchor()}
          data-level={props.type === 'submenu' && props.level.join('/')}
          offset={{ mainAxis: 8 }}
          open={open()}
          placement={'right-start'}
        >
          {props.type === 'submenu' && props.children}
        </Panel>
      </Show>
      <Show when={toolTipOpen() && props.toolTip && !open()}>
        <LazyTooltip anchor={anchor()} text={props.toolTip!} />
      </Show>
    </li>
  );
};

/** A tooltip gets one Floating UI observer only after the hover delay. */
const LazyTooltip = (props: { anchor: HTMLElement | null; text: string }) => {
  const [element, setElement] = createSignal<HTMLElement | null>(null);
  const position = useFloating(() => props.anchor, element, {
    whileElementsMounted: autoUpdate,
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [
      offset({ mainAxis: 8 }),
      size({
        apply({ rects, elements }) {
          elements.floating.style.setProperty('--max-width', `${rects.reference.width}px`);
        },
      }),
    ],
  });
  return (
    <Portal>
      <div class={popupStyle()} ref={setElement}
        style={{ '--offset-x': `${position.x}px`, '--offset-y': `${position.y}px` }}>
        <div class={toolTipStyle()}>{props.text}</div>
      </div>
    </Portal>
  );
};
