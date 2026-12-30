# Parkside · Basketball shooting sandbox

An open park court, a rack of balls and real ball flight. It is made for a headset with hand tracking: you pick a ball up, bring it to your set point and shoot the way you would outside. No button is pressed. The ball leaves when your hand stops pushing it, and the game measures that release: speed, launch angle, backspin, where the ball came down on the rim, and what to change.

## Play

[Play Parkside on Oasis VR](https://oasis-vr.vercel.app/parkside/). The Oasis catalog hosts the game at `/parkside/` and adds `data-home="/"` to the opening `<html>` tag of its copy, which puts a **Back to simulations** link in the menu of that installation only.

To run it yourself, use Node.js 22.13 or newer. From the repository root, run

```sh
npm ci
npm run dev:basketball
```

Open [localhost:5173](http://localhost:5173/). For a portable copy, run `npm run build:basketball` and open `dist/Parkside.html`, or serve the single `index.html` inside `dist/Parkside.zip` over HTTPS. The page holds the code, textures, hand models, fonts and sound. It makes no network requests.

On a headset, open the HTTPS page (or use `adb reverse tcp:5173 tcp:5173` with the development server) and choose **Enter VR**. Put the controllers down to play with your hands. Clear the space above and in front of you first: a real shooting stroke goes over your head.

| Input | How it works |
| --- | --- |
| Bare hands | Cup a ball with your fingers, or scoop it onto an open palm. Carry it however you like. Shoot with the hand under and behind the ball, as you would outside: it leaves when your hand can no longer keep up with it, and a wrist snap adds pace and backspin. Press the switches on the courtside stand with a fingertip, from the front. |
| Controllers | Squeeze or pull the trigger near a ball to hold it. Let go at the top of the stroke. Flick a thumbstick left or right to change spots. A or X calls the rack to you. |
| Mouse | Click the court, aim the dot at the rim, hold the button (or Space) to load, and let go at the green mark. Wheel or Q and E change the arc. W A S D walk, Shift runs. 1 to = or [ and ] change spots. R calls the rack. M opens the menu. |
| Touch | Drag to look, then hold the shoot button. |

## What it teaches

Every attempt is settled as a swish, a make off the rim or board, a rim-out, a board miss or an air ball, and is drawn on three surfaces: the flat-screen card, the stand beside you, and the scoreboard on the fence.

- **Entry angle.** The rim a ball can drop through cleanly is `2R − 2r / sin(entry)` wide. At 45° that is 12 cm. Below about 32° it is nothing.
- **Depth and left or right.** Where the ball's centre crossed rim height, against the point that gives the most room at that arc. The rim diagram shows it from above.
- **Pace.** Your release speed against the speed that arc needed, as a percentage. Two percent is the difference between a swish and the front rim from the free-throw line.
- **Backspin** in revolutions a second. With tracked hands it follows how fast your wrist turned over as the ball left.
- **Form grade** from A to E, built from arc, depth, line and spin, so a lucky bounce does not hide a poor release. One coaching sentence names the first thing to fix.
- **Consistency** over your last twelve attempts, and a shot chart of the session.

Drills: an open run, **Around the arc** (make one from five spots and the line in the fewest shots), **Free-throw streak** and **Sixty seconds**. Bests are kept in the browser.

Setup, on the stand or in the menu: assist level, arm power, ball (size 7 composite, size 7 street rubber, size 6), nylon or chain net, single or double rim, shot trail, hand tone and sound.

## The physics

`physics.js` steps the ball 480 times a second in SI units, and finds each contact at the moment it begins instead of a step late.

| Part | Model | Where the number comes from |
| --- | --- | --- |
| Gravity, air | 9.81 m/s², air 1.2 kg/m³, buoyancy included | Standard |
| Drag | C<sub>d</sub> 0.54 below about 5 m/s, falling to 0.40 above | Wind-tunnel work on a size 7 ball (Zhang and others, 2026) gives 0.5 to 0.55 low and 0.3 to 0.4 above 6 m/s. Okubo and Hubbard used 0.54 |
| Lift from spin | C<sub>L</sub> = 1.5·S for S < 0.1, then 0.09 + 0.6·S, capped at 0.4, with S = r·ω/v | Nathan's fit to spinning-ball data. Nobody has published it for a basketball, so this is borrowed |
| Spin decay | 30 s | A baseball figure. It changes nothing over a one-second shot |
| Ball | Thin shell, I = ⅔·m·r². Size 7: 0.1193 m, 0.62 kg. Size 6: 0.1152 m, 0.54 kg | FIBA equipment rules |
| Bounce | Dropped from 1.8 m, the composite balls come back to 1.05 to 1.06 m at the underside | FIBA allows 1.035 to 1.085 m. The street rubber ball is livelier on purpose (1.13 m) |
| Rim | 8 mm rod, 457 mm inside, 152 mm from the board. Friction 0.5. The free end gives like a 40 kN/m spring in series with the ball's 45 kN/m and returns a fifth of what it takes up | Sizes from FIBA. Stiffness from measured rims (28 to 50 kN/m). The returned fifth is chosen, not measured |
| Backboard | Solid, friction 0.6 | Okubo and Hubbard's slip tests, read second-hand |
| Net | 96 knots on cords that go slack. It can only slow a ball, never throw one | Strengths set by eye against slow-motion footage. Nobody has published them |

| Check | Result |
| --- | --- |
| Free throw at 52°, 3 rev/s, released at 2.13 m | Needs 7.30 m/s. 1.0 s of flight, peak 3.83 m, entry 43.5° |
| Same shot in a vacuum | 7.15 m/s, the textbook figure, so air costs about 2% |
| Pace window from the line at 52° | Scores from 1.25% slow to 1.75% fast |
| Room to drop clean | 3.6 cm at 52°, 6.8 cm at 60°, none below a 45° launch from that height |
| Measured free throws (7.02 ± 0.15 m/s at 53°) | The game asks 7.06 m/s from a 2.5 m release and 6.99 from 2.6 m. The release height is my assumption |
| Measured threes (8.71 ± 0.14 m/s at 49.7°) | The game asks 8.80 m/s from 2.5 m at 6.75 m |
| Same contact at 72, 90 and 480 Hz | Speed after a rim hit agrees within 0.12 m/s |

Sources read for this: the FIBA and NCAA equipment rules, Slegers and others (2021) and Inaba and others (2017) for measured release speed, angle and backspin (1.8 to 2.4 rev/s), Tran and Silverberg (2008) for the 52° and 3 rev/s free throw, Zhang and others (2026) for drag, Nathan (2006) for lift, Winarski (2023) for rim stiffness. Okubo and Hubbard's contact papers were only available as abstracts and quotations in other work.

### Letting go without a button

`hold.js` replays the ball on your hand the way a real ball would ride it.

1. **Carrying.** A hand can only push. While you hold the ball the game asks whether any palm could supply the force its motion needs. A still palm can carry a ball on top or against its side, and cupped fingers can carry it from above.
2. **The push.** Once a stroke starts, the hand's poses are joined by a smooth curve and the ball is replayed on it at 2,000 steps a second. While your wrist is firm the fingers keep the ball on its seat over the knuckles, with up to 60 N.
3. **The release.** When the wrist turns over faster than 4 rad/s the fingers open, fully by 8 rad/s. The ball is then on a flat hand: pushed along the palm's normal, gripping and rolling along the fingers, and gone when the hand slows or it runs off the fingertips.
4. **What is reported.** The speed, angle and height are those at the instant the ball left the hand. The game only knows that about 65 ms later (100 ms when hands are tracked at 30 Hz), so the ball is then flown forward from that instant with the full physics.

With a stiff wrist the ball leaves with exactly the hand's velocity at the moment the hand decelerates harder than gravity. A wrist snap adds roughly the fingers' own speed and flattens the launch, as it does outside.

Three things in this are chosen, not measured: the 60 N hold, the 4 and 8 rad/s at which fingers open, and the backspin. A flat hand cannot wipe down the back of a ball as flexing fingers do. Held on a turning hand, the replayed ball even picks up about one turn a second of topspin. So backspin is added by rule: 2 rad/s for each rad/s the hand was turning over as the ball left, up to 18 rad/s. That is fitted so the total comes to about 0.15 rev/s for each rad/s of peak wrist speed. Jump-shot wrists are reported to peak near 13 to 16 rad/s (730 to 910°/s, a figure I saw only in a search result for Okazaki and Rodacki's 2012 table), and on made-up strokes in that range the game gives 2.15 ± 0.33 rev/s against the 1.8 to 2.4 measured. A stiff wrist gives none. Controllers and the mouse cannot read fingers, so they get 1.9 rad/s of backspin per m/s of pace and say `est.` beside it.

Assist never changes your launch angle, and never spoils a shot that was going in. `Sim` changes nothing. `Pro`, `Standard` and `Arcade` remove 30%, 55% and 80% of a small error in aim and pace, and leave a bad miss alone. **Arm power** scales a headset throw for rooms where you cannot jump or follow through. Open run has no clock.

### How well the release is read

Measured on made-up strokes whose true release is known from the same hand model run on the exact motion. Sixty random strokes per row: peak 5 to 10 m/s, with and without a wrist snap, aimed up to 25° off line. Each joint of the hand is given independent random jitter.

| Tracking | Speed error | Launch angle | Left or right |
| --- | --- | --- | --- |
| 72 Hz, no jitter | 0.1% ± 0.4 | ± 0.3° | ± 0.1° |
| 72 Hz, 1 mm | 0.1% ± 0.8 | ± 0.6° | ± 0.6° |
| 72 Hz, 2 mm | 0.1% ± 1.3 | ± 1.1° | ± 1.1° |
| 72 Hz, 4 mm | 0.6% ± 2.6 | ± 2.2° | ± 2.3° |
| Hands at 60 Hz, 1 mm | 0.2% ± 0.7 | ± 0.5° | ± 0.6° |
| Hands at 30 Hz, 1 mm | 0.4% ± 0.9 | ± 0.8° | ± 0.8° |
| Hand out of sight for up to 100 ms near the top | Within about 1%, 2% at worst | ± 1.4° | ± 1.4° |
| Hand out of sight for 150 ms from before the top | Reads 7 to 25% slow: the ball keeps only the motion last seen | | |

For scale, real shooters repeat a free throw within about 0.09 m/s (1.2%) and 1.3°. Every one of these strokes was read as a shot. Carrying was checked the same way: standing, walking, bobbing and turning in a second with the ball on the palm gave no drops in 40 trials each at up to 2 mm of jitter. Stopping a fast lift harder than gravity does let the ball go, as it would.

## Tests

```sh
npm run test:basketball
```

Twenty-five unit tests cover flight against the reference numbers, the make window, bounce height, contact with rim, board and net at different frame rates, the hand model against a closed-form release, the release at 30 to 120 Hz with noisy and interrupted tracking, carrying, assist limits, shot analysis, drills and the scorebook. The browser tests play the built page: an aimed mouse release that scores, touch, and an emulated Quest 3 session in which a tracked hand fails to lift a ball with an open palm, carries it with cupped fingers, shoots once with a stiff wrist (checked against the calculated release within 3%) and once with a snap, and presses a switch on the stand, then the same with controllers.

## Limits

- It has not been played on a physical headset. Everything about hand tracking above comes from an emulator and from made-up strokes. How a real tracker's errors are shaped, and whether real hands move as those strokes do, is unknown until someone shoots in it.
- The headset is trusted to stamp each frame with the time its hand pose is for. If a headset does not, speeds will be noisier than the table says.
- Backspin from tracked hands follows a rule fitted to typical numbers, as described above. It is not worked out from the fingers, and the game sees how fast the whole hand turns, forearm included, so a real stroke may read higher than the fit assumes.
- From a 2.13 m release at the line, no launch below about 45° can drop without touching the rim. The game says so when that is why a shot missed.
- The net's effect on the ball is set by eye.
- Frame rate on a headset is unmeasured. The scene draws about 120 batches and 140,000 triangles per eye.
- The backboard does not shake. There is no dribbling, no defender and no wind.
