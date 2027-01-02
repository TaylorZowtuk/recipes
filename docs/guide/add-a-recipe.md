# Add a recipe

Add a recipe to the Collection from a website. This page covers every path and every message in
**Add a recipe**. For a first walk-through, use the tutorial
[Add a recipe and check it](../getting-started/add-and-validate-a-recipe.md). For why it works like
this, see [Recipe lifecycle](../concepts/recipe-lifecycle.md).

!!! info "Editors only"
    Only signed-in Editors can add recipes. A Visitor who opens `/add` sees "Only the household’s
    editors can add recipes." and a **Sign in** button. See [Roles and sign-in](roles-and-sign-in.md).

## Before you start

- Sign in as an Editor.
- Be online. **Add a recipe** never queues a change for later.
- Have the address of **one recipe page**, not a site's home page. It must start with `http://` or
  `https://`.

## Overview

```mermaid
flowchart TD
    A[Open Add a recipe] --> B[Paste the address. Select Fetch.]
    B --> C{Result}
    C -->|recipe found| R[Review screen]
    C -->|already in the Collection<br/>or already waiting| D[Note with a link. Nothing changes.]
    C -->|page not found,<br/>not an address| E[Error. Correct the address.]
    C -->|cannot fetch it now| Q[Waiting to be added list]
    Q -->|Paste its page| P[Paste the page]
    P --> R
    Q -->|Discard| X[Removed. Source is free.]
    R -->|Save recipe| S[Collection: Enrichment pending]
```

## Open Add a recipe

You can open it in two ways:

| Way | Steps | What is different |
| --- | --- | --- |
| The account menu | Select **Account** (1). Select **Add a recipe** (2). | An empty form. |
| A Favorite Site | On the **Sites** tab, select **Add a recipe from this site**. | The site opens in a new browser tab. The form shows "Adding a recipe from *site*. Find one at that site, then paste its address here." The address field stays empty. See [Favorite Sites](favorite-sites.md). |

![The account menu open, with the Account button and Add a recipe marked](../images/guide/add-a-recipe-menu.png){ width="320" }

**Add a recipe** always opens with an empty form, also when you open it again from the menu while you
review a recipe. Anything you did not save is lost.

## Fetch a recipe from its address

1. Copy the recipe page's address from your browser.
2. Paste it in **Recipe web address**.
3. Select **Fetch**.

   While the API reads the page, the button shows **Fetching…** and the form says "Fetching the
   recipe…". It can take up to about 20 seconds.

The result is one of these:

| Result | What you see | What to do |
| --- | --- | --- |
| A recipe was found | The review screen | [Review and save](#review-and-save) |
| The Source is already a recipe | "This recipe is already in the Collection." and an **Open it** link | Select **Open it** to see the recipe. Nothing was fetched. |
| The Source is already waiting | "This recipe is already waiting to be added, in the list below." | Use the entry in **Waiting to be added**. |
| The page could not be read now | A note, and a new entry in **Waiting to be added** | See [Waiting to be added](#waiting-to-be-added) |
| An error | A red message under the form | See [Messages](#messages) |

When the result is a duplicate or a new waiting entry, the form clears the address.

![The duplicate note with the Open it link marked](../images/guide/add-a-recipe-duplicate.png){ width="320" }

### Which addresses are the same recipe

Plateful compares addresses after it normalises them. So `http://www.example.com/soup/?utm_source=x`
is the same recipe as `https://example.com/soup`. Other query parameters, and the case of the path,
make a different address. The full rules are in
[Recipe lifecycle: Sources and the Source Guard](../concepts/recipe-lifecycle.md#sources-and-the-source-guard).

### What ingest reads from the page

Ingest reads the page's schema.org recipe data. It keeps only what the page says, as written:

| Field | From the page | Notes |
| --- | --- | --- |
| Title | The recipe's name | Required |
| Ingredient lines | Each line as written, with component headings such as "For the sauce" | At least one line is required |
| Steps | Each instruction | Can be empty |
| Description, author | If the page gives them | |
| Site name | The page's own site name | Else the host, such as `example.com` |
| Yield | As written, such as "Serves 4" | Ingest also reads the servings, if the text gives them. You can [set them](edit-a-recipe.md#servings) after you save. |
| Prep, Cook, Total | As written | ISO durations such as `PT15M` show as "15 min". Other text, such as "about 30 minutes", shows as written. |
| Candidate Photos | The recipe's `image`, then the page's `og:image` | At most 8 |

Ingest does not parse amounts, units or ingredients. Enrichment does that later. See
[Recipe lifecycle](../concepts/recipe-lifecycle.md#enrichment-status).

## Review and save

The review screen shows the Original as captured. You cannot change the captured text here. You set
only the Preview Photo, its Focal Point, Difficulty and Tags.

![The review screen with the site name, title, photo count, No photo and a Candidate Photo marked](../images/guide/add-a-recipe-review.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | Site name | The site, as the page names itself |
| 2 | Title | The captured title. **By** *author* is under it, if the page gives one. |
| 3 | Photo count | "Getting the photos…", then "N photos", or "No photos were found." |
| 4 | **No photo** | Saves the recipe with no Preview Photo. The Card shows the Empty Plate. |
| 5 | A Candidate Photo | Makes this photo the Preview Photo |

### Candidate Photos

While you look at the review, the app stores each Candidate Photo in Plateful, two at a time. Each
photo appears in the picker when it is stored.

| Situation | What you see | Result |
| --- | --- | --- |
| Photos are still storing | "Getting the photos…" and grey placeholders. **Save recipe** is off: "Save waits until the photos are in." No option looks chosen. | Wait. You can choose **No photo** now, and it stays chosen. |
| All photos stored, you chose nothing | The first photo is chosen, centred | It becomes the Preview Photo |
| A photo fails to store | It drops out of the picker. No message. | Nothing else changes. Plateful is busy: the app tries a photo two more times (after 1 s and 2 s) before it drops it. |
| No photos on the page, or none stored | "No photos were found." Only **No photo** | The recipe has the Empty Plate |

![Photos still storing, with the status, the Save recipe button that is off and the note marked](../images/guide/add-a-recipe-storing.png){ width="320" }

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| A photo | Shows that photo, cropped round | Usually | The Card and the recipe header show it. Every stored photo is kept with the recipe, also those you did not choose, so you can change the Preview Photo later in [Edit a recipe](edit-a-recipe.md). |
| **No photo** | Shows the Empty Plate: a plate with the recipe's initial | The photos are bad or not of the food | The same. You can add a stored photo later in Edit. |

### Focal Point

When you choose a photo, the whole photo shows under the picker, with a ring on it: the Focal Point.
The round crop keeps that point in view. A small plate at the corner shows the crop.

1. Drag on the photo to move the Focal Point. Or select the photo and use the arrow keys: each press
   moves it 5%.
2. Look at the small plate and the large plate at the top. Both show the crop.

The crop is calculated when the photo shows. Plateful stores only two numbers, so you can change the
Focal Point later in Edit without a new image.

### Captured recipe, Difficulty and Tags

Below the photo are the description, the Stated Times and Yield, and the **Ingredients** and
**Steps** tabs of the captured recipe. Check that they match the page.

![The review form with Difficulty, Tags, Save recipe and Start over marked](../images/guide/add-a-recipe-review-form.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Difficulty** | Optional. Rate **Prep**, **Cook** and **Cleanup** from 1 (easy) to 3 (hard). Rate all three or none. **Clear Difficulty** removes all ratings. |
| 2 | **Tags** | Optional. Separate tags with commas. Blank tags and repeats are dropped. A tag that matches an existing tag, ignoring case, takes the existing spelling. |
| 3 | **Save recipe** | Saves the recipe |
| 4 | **Start over** | Leaves the review and shows the empty form. Nothing is saved. From a pasted page, this button is **Back to the list**. |

| Difficulty choice | What it changes elsewhere |
| --- | --- |
| Rate all three | The Card shows your Difficulty. Enrichment's Suggested Difficulty is not a Review Item. Difficulty filters use it. See [Difficulty](../concepts/difficulty.md). |
| Rate none | Enrichment suggests a Difficulty later. It shows as "Suggested" and is a Review Item. |
| Rate one or two | You cannot save: "Rate all of Prep, Cook and Cleanup, or clear them." |

Select **Save recipe** (3).

**Result:** The app opens the Collection. The new Card has the badge **Enrichment pending**. Every
device sees the recipe on its next sync. The recipe is
[Pending](../concepts/recipe-lifecycle.md#enrichment-status) until the operator runs enrichment.

## Waiting to be added

When the plain fetch cannot read a page, Plateful keeps the address as a **Queued Ingest** in
**Waiting to be added**, oldest first. It reserves the Source, so nobody adds it twice. Only Editors
see this list. It is not a recipe and has no Card.

![The Waiting to be added list with the fetch note, an address, the reason, the badge, Paste its page and Discard marked](../images/guide/add-a-recipe-queued.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Note | Why the fetch did not give a recipe (see the table below) |
| 2 | Address | The page. Select it to open the page in a new tab. |
| 3 | Reason and time | The latest reason and when it was queued |
| 4 | Badge | **Waiting for the fallback** or **Needs the page pasted in** |
| 5 | **Paste its page** | Opens [Paste the page](#paste-the-page) |
| 6 | **Discard** | Removes the entry |

| Badge | Why | What happens next | What you can do |
| --- | --- | --- | --- |
| **Waiting for the fallback** | The site refused or failed the request, could not be reached, or the page had no recipe that a plain fetch could read | The next time the operator runs the Fallback Chain, it tries the page in a real browser, then with a model. It saves the recipe, or marks the entry **Needs the page pasted in**. A temporary failure leaves it waiting, with the new reason. | Wait, paste its page now, or discard it |
| **Needs the page pasted in** | The site's robots.txt does not allow automated fetching, the address leads to a private network, or the Fallback Chain could not read it | Nothing automatic | Paste its page, or discard it |

| Reason in the list | Meaning |
| --- | --- |
| The site doesn’t allow automated fetching | robots.txt refuses Plateful |
| The site turned the request away | The site answered 403 or another 4xx, or the address is on a private network |
| The site asked for fewer requests | The site answered 429 |
| The site had an error | The site answered 5xx, or its robots.txt failed |
| The site couldn’t be reached | No connection, a timeout, too many redirects, or a page over 2 MB |
| No recipe was found on the page | The page loaded, but had no recipe data |

The Fallback Chain is an operator task. See
[Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md).

### Choose what to do with a waiting entry

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Wait | Nothing now | The entry is **Waiting for the fallback** and the operator runs the Fallback Chain soon | The Fallback Chain saves a recipe (Pending), or changes the badge |
| **Paste its page** | You give Plateful the page's HTML | You can open the page in your browser, and you want the recipe now | The saved recipe is **Add a recipe**'s. The entry leaves the list. |
| **Discard** | Removes the entry and frees its Source | The address is wrong, or you do not want the recipe | You can add the address again later. Nothing else changes. |

To discard:

1. Select **Discard**.
2. The browser asks "Discard *address*? It leaves the list, and you can add it again later." Select
   **OK**.

**Result:** The entry leaves the list.

## Paste the page

Use this when Plateful cannot fetch a page but you can open it in your own browser.

!!! warning "Paste the page's HTML source, not its text"
    Plateful reads only the page's source (HTML). Text that you select on the page has no recipe data.
    Plain text is not supported.

1. In **Waiting to be added**, select **Paste its page** on the entry.
2. Open the address (1) in a browser. Use a computer if you can: phone browsers often cannot show a
   page's source.
3. Show the page's source. In most desktop browsers, press ++ctrl+u++ (++cmd+option+u++ on a Mac).
4. Select all of the source and copy it.
5. Paste it in **The page’s source (HTML)** (2).
6. Select **Read the page** (3).

   ![The Paste the page screen with the address, the source field, Read the page and Back to the list marked](../images/guide/add-a-recipe-paste.png){ width="320" }

**Result:** The same review screen as a fetched recipe opens. [Review and save](#review-and-save). Save
turns the entry into the recipe, and it leaves the list.

- **Back to the list** (4) returns to the list. Your paste is not kept.
- The paste stays in the field after an error, so you can correct it.
- Plateful never stores the pasted HTML. It keeps only the recipe it reads from it.

## Messages

### Fetch messages

A fetch message shows under the address field (1):

![The address field with a red fetch message under it, marked](../images/guide/add-a-recipe-error.png){ width="320" }

| Message | Cause | What to do |
| --- | --- | --- |
| That isn’t a web address. Paste one that starts with https://. | The field is empty, or the text is not an http or https address | Paste the full address |
| That page isn’t on the site. Check the address and try again. | The site answered 404 or 410. Nothing is stored. | Check the address. Open it in your browser. |
| This recipe is already in the Collection. **Open it** | Its Source is already a recipe | Open it. To add it again, delete that recipe first. |
| This recipe is already waiting to be added, in the list below. | Its Source is already a Queued Ingest | Use the entry in the list |
| This site doesn’t allow automated fetching, so the recipe needs its page pasted in. It’s in the list below. | robots.txt refuses it, or a private address | [Paste the page](#paste-the-page) |
| The recipe couldn’t be fetched, so it’s waiting for the fallback. It’s in the list below, where you can paste its page now. | Any other failure, or no recipe found | Wait for the Fallback Chain, or paste the page |
| Only the household’s editors can add recipes. Sign in again. | Your session ended | Sign in again |
| Something changed in the meantime. Try again. | Another device took the same Source at the same moment, then let it go | Select **Fetch** again |
| Couldn’t reach Plateful. Try again. | No answer from Plateful, a timeout, or a rate limit | Wait a moment and try again |

### Save messages

| Message | Cause | What to do |
| --- | --- | --- |
| Rate all of Prep, Cook and Cleanup, or clear them. | Difficulty is partly rated | Rate all three, or select **Clear Difficulty** |
| This recipe is already in the Collection. **Open it** | Another device saved the same Source while you reviewed | Open it. Your review is not saved. |
| This recipe is already waiting to be added, in the list below. | Another device queued the same Source while you reviewed | Use that entry |
| This recipe isn’t waiting any more, so someone may have finished it. Go back to the list, or look for it in the Collection. | You saved from a pasted page, but the entry was already finished or discarded | Look for the recipe in the Collection |
| Something changed in the meantime. Try again. | A conflict | Select **Save recipe** again |
| Only the household’s editors can add recipes. Sign in again. | Your session ended | Sign in again |
| The recipe couldn’t be saved. Try again. | No answer from Plateful | Try again |

### Waiting list and paste messages

| Message | Cause | What to do |
| --- | --- | --- |
| Nothing is waiting. | The list is empty | Nothing |
| The list couldn’t be loaded. **Try again** | Plateful did not answer | Select **Try again** |
| The list isn’t available offline. | You opened the screen offline | Go online. The list loads by itself. |
| This recipe isn’t waiting any more, so someone may have finished it. Look for it in the Collection. | You discarded an entry that another device already finished or discarded. It leaves the list. | Look for it in the Collection |
| Paste the page’s source (HTML) first. | The paste field is empty | Paste the source |
| No recipe was found in that. Copy the page’s whole source (HTML), not just the text you can see, and paste it again. | The paste has no recipe data | Copy the whole source, not the visible text |
| That’s too large: a page can be about 2 MB at most. Check you copied only this page’s source (HTML), and paste it again. | The paste is over 2 MB | Copy only this page's source |
| This recipe isn’t waiting any more, so someone may have finished it. Go back to the list, or look for it in the Collection. | The entry was finished or discarded on another device | Select **Back to the list** |

Only the latest message shows. A new fetch hides the list's message, and the other way round.

## Offline and other Read-only modes

Every write in **Add a recipe** needs Plateful. Nothing is queued for later.

| State | What you see |
| --- | --- |
| Offline | The form is off: "You’re offline. Add a recipe once you’re back online." On the review: "You’re offline. Save the recipe once you’re back online." On Paste: "You’re offline. Paste the page once you’re back online." **Paste its page** and **Discard** are off. A list that loaded stays on screen. |
| Updating, or the API does not answer while the network is up | The same controls are off, with "Editing is paused." |

![Add a recipe offline, with the note and the address field that is off marked](../images/guide/add-a-recipe-offline.png){ width="320" }

See [Install and use offline](install-and-offline.md).

## After you save

| What | When | Who does it |
| --- | --- | --- |
| The recipe is in the Collection, **Enrichment pending** | At once | The app |
| Enrichment adds facts. The recipe becomes Awaiting Review. | When the operator runs `enrich` | Operator: [Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md) |
| You check each Review Item. The recipe becomes Ready. | When an Editor reviews it | You: [Review enrichment](review-enrichment.md) |
| It joins the Grocery List and fridge matching | When it is Ready | The app |

## Related

- [Add a recipe and check it](../getting-started/add-and-validate-a-recipe.md) (tutorial)
- [Recipe lifecycle](../concepts/recipe-lifecycle.md)
- [Favorite Sites](favorite-sites.md)
- [Edit a recipe](edit-a-recipe.md): change the Preview Photo, Difficulty, servings and Tags, or delete a recipe
- [Bulk import](../operate/bulk-import.md): add many recipes at once
