# Roles and sign-in

This page tells you how to sign in as an Editor, what a Visitor sees, how to sign out, and what to do when a
session ends.

## Roles

| Role | Who | How you get it | What you can change |
| --- | --- | --- | --- |
| Visitor | Anyone who opens Plateful | Open Plateful. Do not sign in. | Nothing that other people see. Adjust choices, swaps, step ticks, timers, the Fridge and the Demo stay on your device. |
| Editor | A household member | Sign in with a Google account that is on the Editor Allowlist | The Collection, the Week Plans, the Grocery Lists, the Favorite Sites and the Kitchen settings |

For a full table of what each role can do, see [Visitor or Editor](../getting-started/index.md#visitor-or-editor).

!!! note
    The Editor Allowlist is a list of email addresses in the stack's settings (an SSM parameter). You cannot
    change it in the app. An operator changes it. See [Access](../operate/access.md).

## Sign in

### Before you start

- You have a Google account whose email is on the Editor Allowlist.
- You are online. Sign-in does not work offline.

### Steps

1. Open **Editor sign-in**. Use one of these:

    | From | Control |
    | --- | --- |
    | The account menu | **Sign in** |
    | The Demo banner on the Week tab or a Grocery List | **Sign in** |
    | **Add a recipe**, as a Visitor | **Sign in** |
    | The sync banner, after a session ended | **Sign in to sync them.** |

2. Select **Sign in with Google** (2).

    ![The Editor sign-in screen with the Back button and the Sign in with Google button marked](../images/guide/roles-sign-in.png){ width="320" }

3. In Google's popup, choose your Google account.

    **Result:** the screen says **Signing in…**. Then Plateful goes back to the screen where you opened sign-in,
    and you are an Editor. The account menu now shows **Signed in as** and your email.

!!! tip
    Google's sign-in opens in a popup, also in the installed app on an iPhone, so you stay in Plateful.

### What sign-in changes

| What | Before (Visitor) | After (Editor) |
| --- | --- | --- |
| Week tab and Grocery List | The Demo | The household's Week Plans and Grocery Lists |
| Recipes tab | No review marks | The **Needs Review** chip, review counts and the red dot on **Recipes** |
| Cards | No week button | **+ Week**, or the days the recipe is on this week |
| Recipe screen | **Adjust** and **Cook** | Also **Edit**, **Add to a day** and the review controls |
| Offline copy | Only the recipes you opened (unless installed) | The whole Collection is copied to the device. See [Install and use offline](install-and-offline.md). |
| Account menu | **Kitchen settings**, **Sign in** | **Add a recipe**, **Kitchen settings**, **Sign out** |

### Sign-in messages

| Message | Cause | What to do |
| --- | --- | --- |
| **Loading Google sign-in…** | Google's button is on its way. | Wait. |
| **Checking…** | Plateful is checking if you are already signed in. | Wait. |
| **This Google account isn’t one of this kitchen’s editors.** | The email is not on the Editor Allowlist, or Google did not verify it. | Use another Google account, or ask the operator to add your email. |
| **Google sign-in didn’t go through. Try again.** | Google's answer was not valid. | Select **Sign in with Google** again. |
| **Couldn’t reach Google. Check your connection and try again.** | Google's script did not load. | Check the connection. Select **Try again**. |
| **Sign-in isn’t available right now. Try again later.** | The API did not answer, or sign-in is not set up on this stack. | Select **Try again** later. |
| **You’re offline. Sign in once you’re back online.** | The device has no network. | Connect, then select **Try again**. |
| **You’re signed in as** *email* | You are already an Editor. | Nothing. Select **Back**. |

### What a person who is not on the Allowlist sees

If a Google account is not on the Editor Allowlist, sign-in stops on the **Editor sign-in** screen with an alert (1).
The person stays a Visitor. They can still browse everything that a Visitor can.

![Editor sign-in with the message that the Google account is not one of the kitchen's editors](../images/guide/roles-not-an-editor.png){ width="320" }

A Visitor who opens **Add a recipe** directly (for example, from a saved address) sees
**Only the household’s editors can add recipes.** and a **Sign in** button (1).

![Add a recipe for a Visitor, with the Sign in button marked](../images/guide/roles-add-visitor.png){ width="320" }

## The account menu

Select the account button (top right on a phone, **Account** at the foot of the rail on a desktop).

=== "Visitor"

    ![A Visitor's account menu with Kitchen settings and Sign in](../images/guide/roles-menu-visitor.png){ width="320" }

    | # | Item | What it does |
    | --- | --- | --- |
    | 1 | **Kitchen settings** | Opens Kitchen settings, read-only. |
    | 2 | **Sign in** | Opens **Editor sign-in**. |

=== "Editor"

    ![An Editor's account menu with the email, Add a recipe, Kitchen settings and Sign out](../images/guide/roles-menu-editor.png){ width="320" }

    | # | Item | What it does |
    | --- | --- | --- |
    | 1 | **Signed in as** *email* | The Google account of this session. It is not a control. |
    | 2 | **Add a recipe** | Opens [Add a recipe](add-a-recipe.md). |
    | 3 | **Kitchen settings** | Opens [Kitchen settings](kitchen-settings.md), with its edit controls. |
    | 4 | **Sign out** | Signs you out. See [Sign out](#sign-out). |

Keyboard: `++arrow-down++` and `++arrow-up++` move between items, `++home++` and `++end++` go to the first
and last item, and `++escape++` closes the menu.

## Sign out

!!! warning "Queued Changes are lost"
    If grocery ticks or Extras on this device have not synced yet, sign-out discards them. Plateful asks
    first.

1. Open the account menu.
2. Select **Sign out**.
3. If Plateful asks **N changes haven’t synced and will be lost. Sign out anyway?**, select one:

    | Option | What it does | When to use it | What it changes elsewhere |
    | --- | --- | --- | --- |
    | **OK** | Signs out and discards the Queued Changes. | You do not need the ticks or Extras that did not sync. | The other Editors never see those changes. |
    | **Cancel** | Stays signed in. Nothing changes. | You want the changes to sync first. Go online, wait for the sync banner to go, then sign out. | Nothing. |

    **Result:** the item says **Signing out…**, then the menu closes. You are a Visitor.

When you sign out, Plateful also deletes this device's copy of the household's Week Plans. The Week tab shows
the Demo again. The cached Collection stays.

If the item shows **Couldn’t sign out. Check your connection and try again.**, the API did not answer. You are
still signed in. Go online and try again.

## How long a session lasts

| Event | Effect on your session |
| --- | --- |
| You open or reload Plateful | The session is renewed, at most once a day. |
| One year passes after the last renewal | The session ends. Sign in again. |
| An operator removes your email from the Editor Allowlist | The session stops working within about 5 minutes. |
| You sign out | The session ends on this device only. Your other devices stay signed in. |
| The device is offline | Plateful remembers that you are an Editor, and shows the Editor's screens. It checks again when the device is back online. |

Each device has its own session. Signing in on a phone does not sign in your laptop.

## When a session ends during an action

A session can end on the server while the device still shows the Editor's screens, for example a year after
the last renewal, or after a removal from the Allowlist. What happens next depends on the change.

```mermaid
flowchart TD
    A[Editor makes a change] --> B{Grocery tick or Extra?}
    B -- Yes --> C[Queued Change kept on the device]
    C --> D[API refuses: not an Editor]
    D --> E[Queue kept, device becomes a Visitor]
    E --> F["Banner: N changes waiting to sync. Sign in to sync them."]
    F --> G[Editor signs in]
    G --> H[Queued Changes replay in order]
    B -- No --> I[API refuses the save]
    I --> J["Message: Only the household’s editors can … Sign in again."]
    J --> K[Unsaved changes stay on screen]
```

### Grocery ticks and Extras

These are Queued Changes. Plateful keeps them on the device until the API takes them.

1. If the API refuses a Queued Change because you are not an Editor, Plateful keeps all the Queued Changes.
2. Plateful checks the session again. It finds that you are a Visitor, so the Week tab shows the Demo.
3. A banner shows at the top of every screen: **N changes waiting to sync. Sign in to sync them.** (1).

    ![The sync banner with 3 changes waiting and the Sign in to sync them link marked](../images/guide/roles-sync-sign-in.png){ width="320" }

4. Select **Sign in to sync them.** and sign in.

    **Result:** Plateful sends the Queued Changes in the order you made them. The banner goes. The other Editors
    see the ticks and Extras.

!!! note
    The Queued Changes stay on the device until you sign in, even if you close Plateful. Only **Sign out**
    discards them.

### Every other change

Edits to a recipe, a review, the Week Plan, the Favorite Sites or the Kitchen settings are not queued. If the
session ended, the save fails with a message such as:

- **Only the household’s editors can edit recipes. Sign in again.**
- **Only the household’s editors can change the Week Plan. Sign in again.**
- **Only the household’s editors can change Kitchen settings. Sign in again.**

Your unsaved changes stay on the screen. To continue:

1. Write down or copy the changes that you want to keep.
2. Reload Plateful. The device now shows you as a Visitor.
3. Sign in, then make the changes again.

## The Demo for Visitors

A Visitor sees a Demo in place of the household's Week Plans and Grocery Lists. The household's plans are
private to its Editors.

![The Week tab for a Visitor, with the Demo banner's Sign in button marked](../images/guide/roles-demo.png){ width="320" }

| Fact | Detail |
| --- | --- |
| What it is | A made-up Week Plan and its Grocery List, built on your device from the Ready recipes in the Collection. |
| Banner | **Demo — changes aren’t saved**, with **Sign in to plan the household’s week.** (Week tab) or **Sign in to see the household’s Grocery List.** (Grocery List), and a **Sign in** button (1). |
| Each week | Each week has its own Demo. The same week gives the same Demo on every device. One to three days are free; the other days have one recipe, sometimes two. |
| Ratio Recipes | A spice blend with a default Batch Size is planned at that size. One without a default is planned at 6 tbsp (by volume) or 100 g (by weight). |
| What you can change | Everything that an Editor can change on a Week Plan and a Grocery List: add and remove recipes, change amounts, tick items, add Extras, mark Pantry Staples. |
| Where changes go | Only to the memory of this page. A reload brings back each week as Plateful made it. Nothing is sent to the API. |
| Sign in | When you sign in, the household's Week Plan replaces the Demo. The week you were on stays on the screen. |

## Related

- [Install and use offline](install-and-offline.md): the sync banner and Queued Changes offline.
- [Offline and sync](../concepts/offline-and-sync.md): why only ticks and Extras are queued.
- [Week Plan](week-plan.md) and [Grocery List](grocery-list.md).
- [Access](../operate/access.md): how an operator changes the Editor Allowlist.
