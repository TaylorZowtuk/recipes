# Install and use offline

Plateful is a web app that you can install like an app. Installed, it opens from the home screen, keeps the
whole Collection on the device and works without a network. This page tells you how to install it, what works
offline, and what the banners mean.

## Install Plateful

Plateful has no install button of its own. Use your browser's install command. The app installs as
**Plateful**, with its own icon, and opens in its own window without the browser's address bar.

### Before you start

- Open your household's Plateful address in the browser in the table below.
- Optional: sign in first, if you are an Editor. You can also sign in after you install.

### Steps

| Device | Browser | Steps |
| --- | --- | --- |
| iPhone or iPad | Safari | 1. Select the **Share** button. 2. Select **Add to Home Screen**. 3. Select **Add**. |
| Android | Chrome | 1. Open the browser menu (⋮). 2. Select **Install app** or **Add to Home screen**. 3. Select **Install**. |
| Computer | Chrome or Edge | 1. Select the install icon at the right of the address bar, or open the browser menu and select **Install Plateful**. 2. Select **Install**. |

The command names belong to the browser, not to Plateful. They can change between browser versions.

**Result:** a Plateful icon is on the home screen or in the list of apps. Open Plateful from it.

### What installing changes

| | In a browser tab | Installed |
| --- | --- | --- |
| Window | Browser tab with an address bar | Own window, no address bar |
| What Plateful copies to the device | Only the recipes you opened (unless you are signed in as an Editor) | The whole Collection: every recipe and every Card photo |
| Storage | The browser can clear it. Safari clears data of sites that are not installed after 7 days without a visit. | Plateful asks the browser to keep it |
| Sign-in | Google popup | Google popup, in the app |

!!! tip
    If you are an Editor, Plateful copies the whole Collection also in a browser tab. Install it anyway on your
    phone, so that iOS does not clear the copy.

## What Plateful keeps on the device

```mermaid
flowchart LR
    A{Installed, or an Editor signed in?} -- Yes --> B[Every recipe and every Card photo]
    A -- No --> C[Only the recipes you opened]
    B --> D[Full-size photo of each recipe you open, up to about 200 MB]
    C --> D
```

| What | Kept when | Notes |
| --- | --- | --- |
| The app itself, with its fonts | Always, after the first visit | The app opens offline. |
| The Collection list (Cards, Kitchen settings, Favorite Sites, Canonical Ingredients) | After the first load | The newest copy that the device has shows offline. |
| Recipes | Installed or Editor: all. Otherwise: the ones you opened. | A newer version replaces an older one when Plateful finds it. |
| Card-size photos | Installed or Editor: all | |
| Full-size photos | When you open the recipe | Up to about 200 MB. The photos opened least recently go first. Offline, a recipe without its full-size photo shows the Card-size photo. |
| This week's and next week's Week Plans | Editors | Other weeks are kept after you look at them. |
| Fridge, step ticks | Always on this device | They are never sent to the API. |
| Adjust choices, swaps | Only while the recipe is open | They reset when you leave the recipe. See [Adjust a recipe](adjust.md#what-is-remembered). |
| Queued Changes (grocery ticks and Extras) | Editors, until the API takes them | See [Queued Changes](#queued-changes). |

Plateful copies the recipes slowly, about one request a second, so that a few phones together stay under the
stack's rate limit. The first full copy can take some minutes for a big Collection. Keep Plateful open while it
works.

## What works offline

| Feature | Offline | Notes |
| --- | --- | --- |
| Browse, search and filter the Collection | Yes | From the device's copy. |
| Read a recipe | Yes, if it is on the device | Otherwise the recipe shows **Not available offline.** |
| Adjust, swaps, Cooking mode, timers, step ticks | Yes | |
| Nutrition, units, Difficulty | Yes | |
| Fridge | Yes | |
| Week Plan (Editor) | Read only | This week and next week. Edits show **You’re offline. Plan the week once you’re back online.** |
| Grocery List: tick and untick items, add or change Extras (Editor) | Yes, queued | See [Queued Changes](#queued-changes). |
| Grocery List: other actions (Editor) | No | **You’re offline. Ticks and added items sync later; the rest waits until you’re back.** |
| Edit a recipe, review, Our Version (Editor) | No | **Edit** is greyed out: **You’re offline. Edit the recipe once you’re back online.** |
| Kitchen settings, Favorite Sites (Editor) | No | **Edit** is greyed out. |
| Add a recipe (Editor) | No | **You’re offline. Add a recipe once you’re back online.** |
| Sign in | No | **You’re offline. Sign in once you’re back online.** |

### A recipe that is not on the device

If you are a Visitor in a browser tab and you open a recipe that you never opened before, the recipe shows
**Not available offline.** (1). Go online, then select **Try again** (2).

![A recipe offline, with Not available offline and the Try again button marked](../images/guide/install-offline-not-cached.png){ width="320" }

### Edits are greyed out

Offline, an Editor's edit controls are greyed out with the reason under them. **Adjust** (1) and **Cook** (2)
still work. **Edit** (3) is off.

**Add to a day** on a recipe and **+ Week** on a Card are not greyed out. They open the day sheet, which shows
the week. Its day rows are off, with **You’re offline. Plan the week once you’re back online.**

![A recipe offline for an Editor: Adjust and Cook work, Edit is greyed out with the offline note](../images/guide/install-offline-edit-off.png){ width="320" }

## The sync banner

Editors see a slim banner at the top of every screen when editing is off or when changes wait to sync.
Visitors never see it, except after a session ended with changes waiting (see
[When a session ends during an action](roles-and-sign-in.md#when-a-session-ends-during-an-action)).

| Banner | Cause | What still works | What to do |
| --- | --- | --- | --- |
| **Offline — ticks will sync later.** | The device has no network. | Reading, cooking, the Fridge, grocery ticks and Extras (queued) | Nothing. The banner goes when the network comes back. |
| **Updating — editing is back in a few minutes.** | A deploy is moving the data to a new format. | As offline | Wait some minutes. |
| **Editing is paused.** | The network is up, but the API does not answer. For example, the stack's cost guard stopped the API. | As offline | Wait. If it lasts, tell the operator. See [Cost guard and kill switch](../operate/cost-guard-and-kill-switch.md). |
| **N changes waiting to sync.** | Queued Changes are on the device and cannot go yet. It shows after one of the banners above, or alone after a send that will try again. | | Nothing. They go when they can. |
| **N changes waiting to sync. Sign in to sync them.** | The session ended. | | Select **Sign in to sync them.** |

=== "Offline"

    ![The banner Offline — ticks will sync later at the top of the Collection](../images/guide/install-offline-editor.png){ width="320" }

=== "Offline with changes waiting"

    ![The banner Offline — ticks will sync later. 4 changes waiting to sync.](../images/guide/install-offline-waiting.png){ width="320" }

=== "Updating"

    ![The banner Updating — editing is back in a few minutes.](../images/guide/install-updating.png){ width="320" }

=== "API does not answer"

    ![The banner Editing is paused.](../images/guide/install-paused.png){ width="320" }

All three Read-only modes (offline, Updating, and the API not answering) act the same way: ticks and Extras queue, and every other
edit is greyed out.

## Queued Changes

A Queued Change is a grocery tick, an untick, or an Extra added, changed or removed, that the API did not take
yet. Plateful shows it as done at once, and keeps it on the device.

```mermaid
stateDiagram-v2
    [*] --> Waiting: Editor ticks or adds an Extra
    Waiting --> Sent: online, editing open
    Sent --> [*]: API takes it
    Sent --> Waiting: no answer or rate limit (tries again)
    Sent --> NeedsSignIn: API says not an Editor
    NeedsSignIn --> Sent: Editor signs in
    Sent --> Dropped: API refuses it for good
    Dropped --> [*]: toast tells the Editor
```

| Fact | Detail |
| --- | --- |
| When they send | At once when online, when the device comes back online, when a poll finds editing open, and when Plateful starts. |
| Order | In the order you made them, one at a time. |
| Where they are kept | In the browser's local storage. They survive a reload, a closed app and a restart. |
| Sent twice | Safe. Each change gives the same result if it is sent again. |
| A change the API refuses for good | Plateful drops it and shows a toast: **1 offline change couldn’t be saved**, with the API's reason if there is one. For example, the week was restored from a backup and the item is gone. |
| Sign-out | Discards them, after a question. See [Sign out](roles-and-sign-in.md#sign-out). |

![A toast saying that 1 offline change couldn't be saved, with the reason](../images/guide/install-dropped.png){ width="320" }

## Changes from other devices

Plateful checks for changes by asking the API for a small version number.

| When | How often |
| --- | --- |
| An Editor has the Week tab or a Grocery List open | Every 3 seconds |
| Any other screen | Every 60 seconds |
| No touch, scroll or key for 5 minutes | Every 60 seconds on the Week tab or a Grocery List, every 5 minutes elsewhere |
| The window comes back into view | At once |
| The window is hidden | Never |

When the Collection changed, the screen keeps the old version until the new one has loaded, then changes.

## Updates after a deploy

| Kind of update | What happens | What you do |
| --- | --- | --- |
| A new version of the app, same data format | It downloads in the background. When you come back to Plateful, it reloads into the new version, with one brief reload and no prompt. | Nothing. |
| A new data format | Plateful sends the Queued Changes it can, deletes its copy of the data, and reloads into the new version. Then it copies the data again. | Nothing. |
| Cooking mode is open, a Timer is in the dock (even a paused one), or you have unsaved input (an open edit, text in Add a recipe, an Extra being typed) | Plateful waits. It tries again the next time you come back to it. | Finish, save or discard, then switch away and back. |

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| **Not available offline.** on a recipe | The recipe is not on the device. | Go online and select **Try again**. To have every recipe offline, install Plateful or sign in as an Editor. |
| **The Collection couldn’t be loaded.** | The first load failed, and the device has no copy. | Select **Try again**. |
| The Week tab shows the Demo, but you are an Editor | The session ended, or you signed out. | Sign in again. |
| Changes waiting to sync do not go | The device is offline, Plateful is updating, or the session ended. | Read the banner. See [The sync banner](#the-sync-banner). |
| An old version of the app stays | The app switches only when you come back to it with no Cooking mode, Timer or unsaved input. | Finish those, then switch away and back, or close Plateful and open it again. |

## Related

- [Offline and sync](../concepts/offline-and-sync.md): why the app works like this.
- [Roles and sign-in](roles-and-sign-in.md)
- [Grocery List](grocery-list.md)
