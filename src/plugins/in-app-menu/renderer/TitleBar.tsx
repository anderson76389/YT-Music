import {
  createEffect,
  createResource,
  createSignal,
  Index,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { css } from 'solid-styled-components';
import { TransitionGroup } from 'solid-transition-group';

import { cacheNoArgs } from '@/providers/decorators';

import { IconButton } from './IconButton';
import { MenuButton } from './MenuButton';
import { Panel } from './Panel';
import { PanelItem } from './PanelItem';
import { WindowController } from './WindowController';

import type { InAppMenuConfig } from '../constants';
import type { MenuSnapshot, MenuSnapshotItem } from '../menu-snapshot';
import type { RendererContext } from '@/types/contexts';

const titleStyle = cacheNoArgs(
  () => css`
    -webkit-app-region: drag;
    box-sizing: border-box;

    position: fixed;
    top: 0;
    z-index: 10000000;

    width: 100%;
    height: var(--menu-bar-height, 32px);

    display: flex;
    flex-flow: row;
    justify-content: flex-start;
    align-items: center;
    gap: 4px;

    color: #f1f1f1;
    font-size: 12px;
    padding: 4px 4px 4px var(--offset-left, 4px);
    background-color: var(--titlebar-background-color, #030303);
    user-select: none;

    transition:
      opacity 200ms ease 0s,
      transform 300ms cubic-bezier(0.2, 0, 0.6, 1) 0s,
      background-color 300ms cubic-bezier(0.2, 0, 0.6, 1) 0s;

    &[data-macos='true'] {
      padding: 4px 4px 4px 74px;
    }

    ytmusic-app:has(ytmusic-player[player-ui-state='FULLSCREEN'])
      ~ &:not([data-show='true']) {
      transform: translateY(calc(-1 * var(--menu-bar-height, 32px)));
    }
  `,
);

const separatorStyle = cacheNoArgs(
  () => css`
    min-height: 1px;
    height: 1px;
    margin: 4px 0;

    background-color: rgba(255, 255, 255, 0.2);
  `,
);

const animationStyle = cacheNoArgs(() => ({
  enter: css`
    opacity: 0;
    transform: translateX(-50%) scale(0.8);
  `,
  enterActive: css`
    transition:
      opacity 0.1s cubic-bezier(0.33, 1, 0.68, 1),
      transform 0.1s cubic-bezier(0.33, 1, 0.68, 1);
  `,
  exitTo: css`
    opacity: 0;
    transform: translateX(-50%) scale(0.8);
  `,
  exitActive: css`
    transition:
      opacity 0.1s cubic-bezier(0.32, 0, 0.67, 0),
      transform 0.1s cubic-bezier(0.32, 0, 0.67, 0);
  `,
  move: css`
    transition: all 0.1s cubic-bezier(0.65, 0, 0.35, 1);
  `,
  fakeTarget: css`
    position: absolute;
    opacity: 0;
  `,
  fake: css`
    transition: all 0.00000000001s;
  `,
}));

export type PanelRendererProps = {
  items: MenuSnapshotItem[];
  level?: string[];
  onClick?: (menuPath: string, radioGroup?: MenuSnapshotItem[]) => void;
};
const PanelRenderer = (props: PanelRendererProps) => {
  const radioGroup = () => props.items.filter((it) => it.type === 'radio');

  return (
    <Index each={props.items}>
      {(subItem) => (
        <Show when={subItem().visible}>
          <Switch>
            <Match when={subItem().type === 'normal'}>
              <PanelItem
                chip={subItem().sublabel}
                commandId={subItem().commandId}
                menuPath={subItem().ytmdPath}
                disabled={!subItem().enabled}
                name={subItem().label}
                onClick={() => props.onClick?.(subItem().ytmdPath)}
                toolTip={subItem().toolTip}
                type={'normal'}
              />
            </Match>
            <Match when={subItem().type === 'submenu' || (subItem().type === 'checkbox' && subItem().submenu)}>
              <PanelItem
                chip={subItem().sublabel}
                commandId={subItem().commandId}
                menuPath={subItem().ytmdPath}
                level={[...(props.level ?? []), subItem().ytmdPath]}
                name={subItem().label}
                toolTip={subItem().toolTip}
                type={'submenu'}
                disabled={!subItem().enabled}
                pluginSwitch={subItem().type === 'checkbox' ? {
                  checked: subItem().checked,
                  refresh: () => props.onClick?.(subItem().ytmdPath),
                } : undefined}
              >
                <PanelRenderer
                  items={subItem().submenu?.items ?? []}
                  level={[...(props.level ?? []), subItem().ytmdPath]}
                  onClick={props.onClick}
                />
              </PanelItem>
            </Match>
            <Match when={subItem().type === 'checkbox'}>
              <PanelItem
                checked={subItem().checked}
                chip={subItem().sublabel}
                commandId={subItem().commandId}
                menuPath={subItem().ytmdPath}
                disabled={!subItem().enabled}
                name={subItem().label}
                onChange={() => props.onClick?.(subItem().ytmdPath)}
                toolTip={subItem().toolTip}
                type={'checkbox'}
              />
            </Match>
            <Match when={subItem().type === 'radio'}>
              <PanelItem
                checked={subItem().checked}
                chip={subItem().sublabel}
                commandId={subItem().commandId}
                menuPath={subItem().ytmdPath}
                disabled={!subItem().enabled}
                name={subItem().label}
                onChange={() =>
                  props.onClick?.(subItem().ytmdPath, radioGroup())
                }
                toolTip={subItem().toolTip}
                type={'radio'}
              />
            </Match>
            <Match when={subItem().type === 'separator'}>
              <hr class={separatorStyle()} />
            </Match>
          </Switch>
        </Show>
      )}
    </Index>
  );
};

export type TitleBarProps = {
  ipc: RendererContext<InAppMenuConfig>['ipc'];
  isMacOS?: boolean;
  enableController?: boolean;
  initialCollapsed?: boolean;
};
export const TitleBar = (props: TitleBarProps) => {
  const [collapsed, setCollapsed] = createSignal(props.initialCollapsed);
  const [ignoreTransition, setIgnoreTransition] = createSignal(false);
  const [openTarget, setOpenTarget] = createSignal<HTMLElement | null>(null);
  const [menu, setMenu] = createSignal<MenuSnapshot | null>(null);
  const [pointerNearTop, setPointerNearTop] = createSignal(true);

  const [data, { refetch }] = createResource(
    async () => (await props.ipc.invoke('get-menu')) as MenuSnapshot | null,
  );
  // Coalesce overlapping refresh messages from main and menu actions.
  let pendingRefresh: Promise<void> | undefined;
  let needsRefresh = false;
  const refreshSnapshot = (): Promise<void> => {
    needsRefresh = true;
    if (!pendingRefresh) {
      pendingRefresh = (async () => {
        do {
          needsRefresh = false;
          await refetch();
          setMenu(data() ?? null);
        } while (needsRefresh);
      })().finally(() => { pendingRefresh = undefined; });
    }
    return pendingRefresh;
  };
  const [isMaximized, { refetch: refetchMaximize }] = createResource(
    async () =>
      (await props.ipc.invoke('window-is-maximized')) as Promise<boolean>,
  );

  const handleToggleMaximize = async () => {
    if (isMaximized()) {
      await props.ipc.invoke('window-unmaximize');
    } else {
      await props.ipc.invoke('window-maximize');
    }
    await refetchMaximize();
  };
  const handleMinimize = async () => {
    await props.ipc.invoke('window-minimize');
  };
  const handleClose = async () => {
    await props.ipc.invoke('window-close');
  };

  const handleItemClick = async (
    _menuPath: string,
    _radioGroup?: MenuSnapshotItem[],
  ) => {
    // Le processus principal a déjà reconstruit le menu Electron à partir
    // du fichier de configuration. Relire TOUT le menu, pas un ancien ID de
    // commande : les identifiants changent lorsque des sous-menus sont ajoutés.
    await refreshSnapshot();
  };

  const listener = (e: MouseEvent) => {
    setPointerNearTop(e.clientY < 32);
  };
  const onOutsideClick = (e: MouseEvent) => {
    if (e.target instanceof Element &&
        !e.target.closest('nav[data-ytmd-main-panel], ul[data-ytmd-sub-panel]')) {
      setOpenTarget(null);
    }
  };

  onMount(() => {
    props.ipc.on('close-all-in-app-menu-panel', async () => {
      setIgnoreTransition(true);
      setOpenTarget(null);
      setIgnoreTransition(false);
    });
    props.ipc.on('refresh-in-app-menu', async () => {
      setIgnoreTransition(true);
      await refreshSnapshot();
      setIgnoreTransition(false);
    });
    props.ipc.on('toggle-in-app-menu', () => {
      setCollapsed(!collapsed());
    });
    props.ipc.on('ytmd:set-menu-collapsed', (value: boolean) => {
      setCollapsed(Boolean(value));
      setOpenTarget(null);
    });

    props.ipc.on('window-maximize', refetchMaximize);
    props.ipc.on('window-unmaximize', refetchMaximize);

    document.body.addEventListener('click', onOutsideClick);
    // Only react when crossing the threshold, not on each mouse pixel.
    window.addEventListener('mousemove', listener, { passive: true });
  });

  createEffect(() => {
    if (!menu() && data()) {
      setMenu(data() ?? null);
    }
  });

  onCleanup(() => {
    window.removeEventListener('mousemove', listener);
    document.body.removeEventListener('click', onOutsideClick);
  });

  return (
    <nav
      class={titleStyle()}
      data-macos={props.isMacOS}
      data-show={pointerNearTop()}
      data-ytmd-main-panel={true}
      id={'ytmd-title-bar-main-panel'}
    >
      <IconButton
        onClick={() => setCollapsed(!collapsed())}
        style={{
          'border-top-left-radius': '4px',
        }}
      >
        <svg height={16} viewBox={'0 0 24 24'} width={16}>
          <path
            d="M3 17h12a1 1 0 0 1 .117 1.993L15 19H3a1 1 0 0 1-.117-1.993L3 17h12H3Zm0-6h18a1 1 0 0 1 .117 1.993L21 13H3a1 1 0 0 1-.117-1.993L3 11h18H3Zm0-6h15a1 1 0 0 1 .117 1.993L18 7H3a1 1 0 0 1-.117-1.993L3 5h15H3Z"
            fill="currentColor"
          />
        </svg>
      </IconButton>
      <TransitionGroup
        enterActiveClass={
          ignoreTransition()
            ? animationStyle().fake
            : animationStyle().enterActive
        }
        enterClass={
          ignoreTransition()
            ? animationStyle().fakeTarget
            : animationStyle().enter
        }
        exitActiveClass={
          ignoreTransition()
            ? animationStyle().fake
            : animationStyle().exitActive
        }
        exitToClass={
          ignoreTransition()
            ? animationStyle().fakeTarget
            : animationStyle().exitTo
        }
        onAfterEnter={(element) => {
          (element as HTMLElement).style.removeProperty('transition-delay');
        }}
        onBeforeEnter={(element) => {
          if (ignoreTransition()) return;
          const index = Number(element.getAttribute('data-index') ?? 0);

          (element as HTMLElement).style.setProperty(
            'transition-delay',
            `${index * 0.025}s`,
          );
        }}
        onBeforeExit={(element) => {
          if (ignoreTransition()) return;
          const index = Number(element.getAttribute('data-index') ?? 0);
          const length = Number(element.getAttribute('data-length') ?? 1);

          (element as HTMLElement).style.setProperty(
            'transition-delay',
            `${(length * 0.025) - (index * 0.025)}s`,
          );
        }}
      >
        <Show when={!collapsed()}>
          <Index each={menu()?.items}>
            {(item, index) => {
              const [anchor, setAnchor] = createSignal<HTMLElement | null>(
                null,
              );

              const handleClick = () => {
                if (openTarget() === anchor()) {
                  setOpenTarget(null);
                } else {
                  setOpenTarget(anchor());
                }
              };

              return (
                <>
                  <MenuButton
                    data-index={index}
                    data-length={data()?.items.length}
                    onClick={handleClick}
                    ref={setAnchor}
                    selected={!!anchor() && openTarget() === anchor()}
                    text={item().label}
                  />
                  <Panel
                    anchor={anchor()}
                    offset={{ mainAxis: 8 }}
                    open={!!anchor() && openTarget() === anchor()}
                    placement={'bottom-start'}
                  >
                    <PanelRenderer
                      items={item().submenu?.items ?? []}
                      onClick={handleItemClick}
                    />
                  </Panel>
                </>
              );
            }}
          </Index>
        </Show>
      </TransitionGroup>
      <Show when={props.enableController}>
        <div style={{ flex: 1 }} />
        <WindowController
          isMaximize={isMaximized()}
          onClose={handleClose}
          onMinimize={handleMinimize}
          onToggleMaximize={handleToggleMaximize}
        />
      </Show>
    </nav>
  );
};
