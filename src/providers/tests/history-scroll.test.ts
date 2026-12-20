import { expect, test } from "@playwright/test";
import { Window } from "happy-dom";

import { setupHistoryPolish } from "../history-polish";

test("history skips appended tracks and still formats new groups and late headings", async () => {
  const view = new Window({ url: "https://music.youtube.com/history" });
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = `
    <ytmusic-browse-response>
      <ytmusic-section-list-renderer>
        <ytmusic-shelf-renderer><h2>Yesterday</h2><div id="contents"></div></ytmusic-shelf-renderer>
      </ytmusic-section-list-renderer>
    </ytmusic-browse-response>`;
  const stop = setupHistoryPolish(doc);
  try {
    await view.happyDOM.waitUntilComplete();
    expect(doc.querySelector("h2")?.textContent).toBe("Hier");

    const list = doc.getElementById("contents")!;
    const row = doc.createElement("ytmusic-responsive-list-item-renderer");
    row.innerHTML = "<h3>Yesterday</h3><button>Lire</button>";
    let scans = 0;
    const query = row.querySelector.bind(row);
    row.querySelector = (selector: string) => {
      scans++;
      return query(selector);
    };
    list.append(row);
    await view.happyDOM.waitUntilComplete();
    expect(scans).toBe(0);
    expect(row.firstElementChild?.textContent).toBe("Yesterday");

    const section = doc.querySelector("ytmusic-section-list-renderer")!;
    const wrapper = doc.createElement("div");
    wrapper.innerHTML = "<ytmusic-shelf-renderer><h2>Today</h2></ytmusic-shelf-renderer>";
    const late = doc.createElement("ytmusic-playlist-shelf-renderer");
    section.append(wrapper, late);
    await view.happyDOM.waitUntilComplete();
    expect(wrapper.textContent).toBe("Aujourd’hui");
    late.innerHTML = '<div id="header"><span id="title">Yesterday</span></div>';
    await view.happyDOM.waitUntilComplete();
    expect(late.textContent).toBe("Hier");
    late.querySelector("#title")!.firstChild!.nodeValue = "Today";
    await view.happyDOM.waitUntilComplete();
    expect(late.textContent).toBe("Aujourd’hui");

    view.history.pushState(null, "", "/library");
    view.dispatchEvent(new view.Event("yt-navigate-finish"));
    late.textContent = "";
    late.innerHTML = "<h2>Yesterday</h2>";
    await view.happyDOM.waitUntilComplete();
    expect(late.textContent).toBe("Yesterday");
    expect(doc.documentElement.hasAttribute("data-ytmd-history-page")).toBe(false);
  } finally {
    stop();
    await view.happyDOM.close();
  }
});

test('history groups only small track lists and leaves pagination and large days independent', async () => {
  const view = new Window({ url: 'https://music.youtube.com/browse/FEmusic_history' });
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = `
    <ytmusic-browse-response>
      <ytmusic-shelf-renderer>
        <div id="contents"></div>
      </ytmusic-shelf-renderer>
    </ytmusic-browse-response>`;
  const list = doc.getElementById('contents')!;
  const track = () => doc.createElement('ytmusic-responsive-list-item-renderer');
  const first = track();
  list.append(first, track(), doc.createElement('template'));
  const stop = setupHistoryPolish(doc);
  const height = () => list.getAttribute('data-ytmd-history-height');
  try {
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBe('112');
    const more = doc.createElement('ytmusic-continuation-item-renderer');
    list.append(more);
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBeNull();
    more.remove();
    list.prepend(track());
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBe('168');
    list.append(...Array.from({ length: 61 }, track));
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBe(String(64 * 56));
    list.append(track());
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBeNull();
    expect(first.parentElement).toBe(list);

    // Desktop shelves can switch to a wrapped track list on navigation.
    const wrapper = doc.createElement('div');
    list.replaceWith(wrapper);
    list.replaceChildren(first, track());
    wrapper.append(list);
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBe('112');
    list.append(more);
    await view.happyDOM.waitUntilComplete();
    expect(height()).toBeNull();
  } finally {
    stop();
    await view.happyDOM.close();
  }
});

test('scrolling keeps the surface stable, dates update on the next batch and leaving cancels work', async () => {
  const view = new Window({ url: 'https://music.youtube.com/history' });
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = `
    <aside></aside>
    <main><ytmusic-browse-response>
      <ytmusic-shelf-renderer><h2>Today</h2></ytmusic-shelf-renderer>
    </ytmusic-browse-response></main>`;
  const stop = setupHistoryPolish(doc);
  const marker = 'data-ytmd-history-scrolling';
  const scroll = (selector: string) => {
    view.document.querySelector(selector)!.dispatchEvent(new view.Event('scroll'));
  };
  try {
    await view.happyDOM.waitUntilComplete();
    scroll('aside');
    expect(doc.documentElement.hasAttribute(marker)).toBe(false);
    scroll('main');
    scroll('main');
    expect(doc.documentElement.hasAttribute(marker)).toBe(false);
    const heading = doc.querySelector('h2')!;
    heading.textContent = 'Yesterday';
    scroll('main');
    expect(doc.documentElement.hasAttribute(marker)).toBe(false);
    await view.happyDOM.waitUntilComplete();
    expect(heading.textContent).toBe('Hier');
    expect(doc.documentElement.hasAttribute(marker)).toBe(false);

    heading.textContent = 'Today';
    scroll('main');
    view.history.pushState(null, '', '/library');
    view.dispatchEvent(new view.Event('yt-navigate-finish'));
    scroll('main');
    expect(doc.documentElement.hasAttribute(marker)).toBe(false);
    await view.happyDOM.waitUntilComplete();
    expect(heading.textContent).toBe('Today');
    heading.textContent = 'Yesterday';
    await view.happyDOM.waitUntilComplete();
    expect(heading.textContent).toBe('Yesterday');
  } finally {
    stop();
    await view.happyDOM.close();
  }
});
