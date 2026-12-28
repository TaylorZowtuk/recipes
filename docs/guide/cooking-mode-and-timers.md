# Cooking mode and timers

Cooking mode shows a recipe full-screen, one step at a time, with the screen kept on. Timers count
down the durations in the steps. Both work for Visitors and Editors, and both work offline.

## Before you start

- Open a recipe. See [Read a recipe](recipe-view.md).
- Optional: choose a scale, units or version in [Adjust](adjust.md). Cooking mode uses the choices
  that you make before you open it.
- Optional: swap an ingredient. Cooking mode uses the swaps made before it opens.

## Open Cooking mode

1. Select **Cook** (or **Resume**) in the recipe's header.

**Result:** Cooking mode opens at the first step that has no Step tick.

| Button | When it shows |
| --- | --- |
| **Cook** | No step of the version shown has a Step tick. |
| **Resume** | At least one step has a Step tick. |
| *(no button)* | The recipe has no steps. |

![A recipe's Steps tab with the Resume button, a ticked step and an unticked step marked](../images/guide/cooking-mode-resume.png){ width="320" }

**Resume** (1) shows because steps 1 and 2 have a Step tick (2). Cooking mode opens at step 3, the first
step with no tick (3).

![Cooking mode at step 3 of Sesame Noodles, with eight callouts](../images/guide/cooking-mode.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Close** (×) | Closes Cooking mode. Changes no Step tick. ++escape++ does the same. |
| 2 | **A+** | Makes the text larger. Select it again for normal text. This device remembers the choice for every recipe. |
| 3 | Progress row | **Step N of M**, your Adjust choices (here **2×**) if not the defaults, the screen status, and a progress bar. |
| 4 | Component | The Component the step belongs to, if the recipe has Components. |
| 5 | Duration | A Timer button. See [Timers](#timers). |
| 6 | **In this step** | Each ingredient this step uses, with the amount this step uses. |
| 7 | **Back** | Goes to the step before. It does nothing on step 1. Changes no Step tick. |
| 8 | **Next** | Ticks this step and goes to the next. On the last step it says **Finish**. |

### The screen status

Cooking mode asks the browser to keep the screen on (the Screen Wake Lock).

| Status | Meaning | What to do |
| --- | --- | --- |
| **Asking to keep the screen on…** | The app asked. The browser has not answered yet. | Wait. |
| **Screen stays on** | The screen does not turn off while Cooking mode is open. | Nothing. |
| **Screen may turn off** | The browser has no Screen Wake Lock, refused it, or let it go. | Touch the screen now and then, or change the phone's auto-lock time. |

When you switch to another app, the browser lets the lock go. When you come back, Cooking mode asks
again.

## Move through the steps

| Action | Step ticks | Where you go |
| --- | --- | --- |
| **Next** | Ticks the step you leave. | The next step. |
| **Finish** (last step) | Ticks the last step, then clears **all** the recipe's Step ticks. | Cooking mode closes. **Cook** shows again. |
| **Back** | No change. | The step before. |
| **Close** or ++escape++ | No change. | Cooking mode closes. **Resume** shows if a step is ticked. |
| Select a Timer's link in the dock | No change. | That Timer's step. |

!!! tip
    To stop in the middle and come back later, select **Close**. The ticks stay on this device.
    Next time, **Resume** opens at the first unticked step.

### While Cooking mode is open

- Your Adjust choices and swaps are fixed. To change them, close Cooking mode, select **Adjust**,
  then open it again.
- If a newer version of the recipe arrives, Cooking mode keeps the one it opened with until it closes.
- If a new version of the app is ready, the app waits to switch to it. It switches only when you come
  back to the app with Cooking mode closed, no Timer in the dock and no unsaved input, so the page does
  not reload while you cook.

## Timers

A Timer counts down a duration from a step. Start it from the recipe's **Steps** tab or from Cooking
mode. Several Timers can run at once.

### Start a Timer

1. Select a duration in a step, for example **8-10 minutes**.

**Result:** the Timer shows in the dock. In Cooking mode the dock is above **Back** and **Next**. On
other screens it floats above the tab bar.

!!! note
    If that Timer already runs, the dock says **The 8-10 minutes timer is already running.** and
    changes nothing. Two durations in one step are two separate Timers.

### The Timer's controls

![A running Timer with five callouts](../images/guide/cooking-mode-timer.png)

| # | Control | What it does |
| --- | --- | --- |
| 1 | Timer link | The recipe, **Step N · <duration>** and the countdown. Select it to go to that step (in Cooking mode, or on the **Steps** tab). |
| 2 | **Pause** / **Resume** | Stops the countdown, or starts it again. The countdown shows **Paused ·** while paused. |
| 3 | **−1** | Takes a minute off. Disabled when the alarm is a minute or less away. |
| 4 | **+1** | Adds a minute. |
| 5 | **Cancel** (×) | Stops the Timer and removes it from the dock. |

### What a Timer does over time

A range, such as 8-10 minutes, is one Timer with two ends. A single duration, such as 10 minutes,
has only the alarm.

```mermaid
stateDiagram-v2
    [*] --> Counting: Select the duration
    Counting --> Chimed: Low end (range only)
    Counting --> Alarming: High end (single duration)
    Chimed --> Alarming: High end
    Counting --> Paused: Pause
    Chimed --> Paused: Pause
    Paused --> Counting: Resume (paused while Counting)
    Paused --> Chimed: Resume (paused while Chimed)
    Alarming --> Chimed: +1, range (a minute from now)
    Alarming --> Counting: +1, single duration (a minute from now)
    Alarming --> [*]: Cancel
    Counting --> [*]: Cancel
    Chimed --> [*]: Cancel
```

| Phase | Countdown shows | Sound | Notice in the dock |
| --- | --- | --- | --- |
| Counting, range | **Check in m:ss** (time to the low end) | None | None |
| Counting, single duration | **Done in m:ss** | None | None |
| Chimed (range, between the ends) | **Done in m:ss** (time to the high end) | One chime: two soft rising notes | **Check the 8-10 minutes, step 3 of …** |
| Alarming | **Time’s up** | Three hard beeps, again every 3 seconds | **Time’s up for the 8-10 minutes, step 3 of …** |
| Paused | **Paused · Check in …** or **Paused · Done in …** | None | None |

A countdown of an hour or more shows `h:mm:ss`.

![A Timer after its chime, with the notice](../images/guide/cooking-mode-timer-chimed.png)

1. The notice says to check the food (1). It goes after 3 seconds.
2. The countdown now counts to the high end (2).

![A Timer at its alarm](../images/guide/cooking-mode-timer-alarm.png)

| # | Control | During the alarm |
| --- | --- | --- |
| 1 | **Time’s up** | The alarm sounds until you act. |
| 2 | **+1** | Stops the alarm and sets it again for one minute from now. |
| 3 | **Cancel** (×) | Stops the alarm and removes the Timer. |

During the alarm, **Pause** and **−1** are not shown.

### +1 and −1 in each phase

| Phase | **+1** | **−1** |
| --- | --- | --- |
| Counting, range | Moves both ends a minute later. | Moves both ends a minute earlier. If the low end is now past, the chime sounds at once. |
| Chimed | Moves the high end a minute later. | Moves the high end a minute earlier. |
| Paused | As above, for the phase it paused in. | As above. |
| Alarming | Silences it. The alarm sounds again in one minute. | Not shown. |
| A minute or less to the alarm | Works. | Disabled. |

### Timers on other screens

![Two Timers in the dock on the Recipes tab](../images/guide/cooking-mode-timers-on-page.png){ width="320" }

1. A Timer keeps running when you leave the recipe (1). The dock shows on every screen.
2. A paused Timer stays paused (2) until you select **Resume**.

| Event | What happens to Timers |
| --- | --- |
| You open another recipe or another tab | They keep running. The dock shows on every screen. |
| You open or close Cooking mode | They keep running. The dock moves into Cooking mode and back. |
| The phone locks, or you switch to another app | The countdown keeps true time. The browser can stop sound while the app is in the background. A chime or alarm that came due sounds when you come back. |
| You reload the page, close the app or the app updates | All Timers are lost. Timers are never saved. The app does not update while any Timer is in the dock, even a paused one. |
| You go offline | No change. Timers do not use the network. |

!!! warning "Keep the app in front"
    Timers send no notifications. They sound only while the app is open and in front. If you lock
    the phone or switch apps, you can miss the alarm. Keep Plateful open while a Timer runs.

The first tap on any Timer control also lets the browser play sound. On an iPhone, the app can play
sound only after a tap.

## Related

- [Cook a recipe](../getting-started/cook-a-recipe.md): a tutorial with Cooking mode and a Timer.
- [Read a recipe](recipe-view.md): Step ticks and durations on the **Steps** tab.
- [Adjust a recipe](adjust.md)
