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
