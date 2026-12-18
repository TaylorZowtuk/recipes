# Favorite Sites

The **Sites** tab lists the recipe websites that the household trusts and returns to. Use it to find
new recipes, and to see how many recipes in the Collection came from each site.

A **Favorite Site** has a name, an address and an optional note. The household sets the order of the
list. Each site's recipe count is calculated, never typed in.

## What everyone sees

Visitors and Editors see the same list.

![The Sites tab as a Visitor sees it, with a site's name, address, note and recipe count marked](../images/guide/favorite-sites-visitor.png){ width="320" }

| # | Part | What it does |
| --- | --- | --- |
| 1 | Name | The household's name for the site |
| 2 | Address | Opens the site in a new browser tab |
| 3 | Note | The household's note. It does not show when it is empty. |
| 4 | Recipe count | "N recipes": the recipes in the Collection on this site's host (see [How the count works](#how-the-count-works)) |

| State | What you see |
| --- | --- |
| Loading | "Loading the Favorite Sites…" |
| No sites | "No Favorite Sites yet." |
| Load failed | "The Favorite Sites couldn’t be loaded." and **Try again** |
| Offline | The list from the last sync. The links need a connection. |

## What Editors see

!!! info "Editors only"
    Editors also see **Edit** and, on each site, **Add a recipe from this site**.

![The Sites tab as an Editor sees it, with Edit and Add a recipe from this site marked](../images/guide/favorite-sites-editor.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Edit** | Opens the list for changes. See [Change the list](#change-the-list). |
| 2 | **Add a recipe from this site** | Opens the site in a new tab, and opens **Add a recipe** in this tab |

## Add a recipe from a Favorite Site

1. On the **Sites** tab, select **Add a recipe from this site** on a site.

   The site opens in a new browser tab. This tab opens **Add a recipe**, with "Adding a recipe from
   *name*. Find one at that site, then paste its address here." (1).
2. In the new tab, find a recipe. Copy its address.
3. Come back to Plateful. Paste the address in **Recipe web address** (2).
4. Select **Fetch**.

   ![Add a recipe opened from a Favorite Site, with the note and the address field marked](../images/guide/favorite-sites-from-site.png){ width="320" }

**Result:** The recipe goes to the review screen. Continue with
[Add a recipe: Review and save](add-a-recipe.md#review-and-save).

!!! note "Why the address field stays empty"
    The site's address is a home page, not a recipe. If Plateful fetched it, it would find no recipe and
    keep a Queued Ingest that you must discard.

## Change the list

All your changes are one Draft. Nothing is saved until you select **Save N changes**.

1. Select **Edit**.

   Each site becomes a form. Plateful counts your changes in the save button.

   ![The Favorite Sites in Edit, with one change made, and every control marked](../images/guide/favorite-sites-edit.png){ width="320" }

2. Make your changes:

   | # | Control | What it does |
   | --- | --- | --- |
   | 1 | Recipe count | The saved count. It goes away when you change the address, and does not show on a new site, because only a save can count them. |
   | 2 | **Name** | The site's name. Up to 200 characters. Required. |
   | 3 | **Address** | The site's address. It must start with `http://` or `https://`. Required. |
   | 4 | **Note** | Optional. Up to 500 characters. |
   | 5 | **Move up**, **Move down** | Moves the site in the list. Off at the top and bottom of the saved sites. |
   | 6 | **Delete** | Removes the site from the Draft. It asks nothing: select **Cancel** to get it back. |
   | 7 | **Add a site** | Adds an empty site at the bottom. A new site cannot move until it is saved: "It can move once it’s saved." |
   | 8 | **Save N changes** | Saves the whole Draft in one write. Off when there are no changes. |
   | 9 | **Cancel** | Discards the Draft |

3. Select **Save N changes**.

**Result:** The list shows the saved sites, in the new order, with new counts. Every device sees the
change on its next sync.

### What counts as a change

| Change | Counts as |
| --- | --- |
| A new name, address or note on a saved site | One change each |
| A deleted site | One change (its field edits go with it) |
| Any new order of the saved sites | One change |
| A new site | One change |
| A field changed and changed back | No change |

If you leave the **Sites** tab, the Draft is lost, as with **Cancel**.

### Options

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Rename | Changes the name on the list | The site's name changed | Only the **Sites** tab. Cards show the site name that the recipe's page gave, not this name. |
| Change the address | Changes the link and the host that the count uses | The site moved, or you want another part of it | The count changes. No recipe changes. |
| Change the note | Changes the text under the address | Remind the household what the site is good for | Only the **Sites** tab |
| Move | Changes the order | Put the sites you use most at the top | Only the order of the list |
| Delete | Removes the site | You do not use the site any more | Only the list. Recipes from that site stay in the Collection. |
| Add a site | Adds a site | You found a new site | Only the list. Its count shows after the save. |

## How the count works

The count is the number of Cards whose host is the same as the site's host. Plateful calculates it
each time it builds the Collection, so it is always current.

| Rule | Example |
| --- | --- |
| The host is lower case, without `www.` | `https://www.Example.com/` and `https://example.com` are the same host |
| A path in the address is ignored | `https://example.org/bread` counts every recipe on `example.org`, not only those under `/bread` |
| A subdomain is a different host | `https://blog.example.com` does not count `example.com` recipes |
| A port other than the default stays part of the host | `https://example.com:8443` is a different host |
| Every recipe on the host counts, whatever its Enrichment Status | A Pending recipe counts |
| Only website Sources count | A spreadsheet Source counts for no site |

Two Favorite Sites cannot have the same host, so no recipe counts twice. The list holds at most 100
sites. Reasons: [ADR 2026-11-03](../adr/2026-11-03-favorite-site-matching-and-startup-creation.md).

!!! note "Counts on older stacks"
    A Card stored before Favorite Sites existed has no host until its recipe is next saved. Such a
    recipe counts for no site until then.

## Messages

| Message | Cause | What to do |
| --- | --- | --- |
| Each site needs a name and an address that starts with https://. | A site has no name, or its address does not start with `http://` or `https://` | Correct the site. Nothing was sent. |
| Two sites are on the same host | Two sites' addresses have one host | Change or delete one. The Draft stays. |
| The list holds at most 100 sites | The save would make more than 100 sites | Delete some sites |
| The Favorite Sites changed on another device. Showing the newer version. | Another device saved first. Your Draft is discarded. | Select **Edit** and make your changes again |
| The Favorite Sites changed on another device, but couldn’t refresh. Reload to see the newer version. | As above, and the reload failed | Reload the page |
| Saved, but couldn’t refresh. Reload to see the latest. | The save worked, but the list did not reload | Reload the page |
| Only the household’s editors can edit Favorite Sites. Sign in again. | Your session ended. The Draft stays. | Sign in again |
| Couldn’t reach Plateful. Try again. | No answer. The Draft stays. | Try again |
| You’re offline. Edit the Favorite Sites once you’re back online. | Offline. **Edit** and the Draft's controls are off. | Go online |
| Editing is paused. | Plateful is updating, or its API stopped answering | Wait |

## Related

- [Add a recipe](add-a-recipe.md)
- [Recipe lifecycle](../concepts/recipe-lifecycle.md)
- [Roles and sign-in](roles-and-sign-in.md)
