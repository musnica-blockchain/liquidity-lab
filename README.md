# Liquidity Lab

**Your wallet says $40,000. Can you get it out in 60 seconds?**

A browser game about selling a coin without crashing its price. Made for **Syntax Hacks 2026**.

* Play: https://liquidity-lab-game.vercel.app
* Code: https://github.com/musnica-blockchain/liquidity-lab

> Made-up coins, no real money, not financial advice. No accounts, no cookies, nothing leaves your device.

| Home | Small coin, mid-round | Memecoin with a bot |
| --- | --- | --- |
| ![Home](screenshots/1-home.png) | ![Small coin](screenshots/3-play-small-coin.png) | ![Memecoin](screenshots/4-play-memecoin-bot.png) |

| Result | The maths of your biggest sale | Phone |
| --- | --- | --- |
| ![Result](screenshots/5-result.png) | ![Maths](screenshots/6-maths.png) | ![Phone](screenshots/7-phone.png) |

## Who made it

Made by Oton, a student, for Syntax Hacks 2026. Oton chose the idea and directs the project. The code was written with Claude Code, an AI coding tool, from Oton's brief. Everything in this repository is new: the first commit is from 17 Dec 2026. The repository lives on a family member's GitHub account.

## The problem

A wallet shows *amount × price*. That number quietly assumes you could sell everything at today's price. You can't: every sale moves the price, and on a small coin it moves a lot. Most people learn this with real money, at the worst moment. Liquidity Lab lets you learn it in a minute, with no money at all.

## How to play

1. Pick a market: **Deep pool**, **Small coin** or **Memecoin**. Each one adds one new thing to learn.
2. You hold a bag that your wallet values at $40,000. The clock gives you 60 seconds.
3. Sell 10%, 25%, 50% or all of what is left (keys 1 to 4, Space sells). Before every sale you see what you would get and how far the price would drop.
4. Whatever is not sold at 0:00 is sold in one go.
5. The result shows where the $40,000 went (kept, falling price, bots, fees), how a patient seller and a seller who dumped everything did **on the same market**, what happened in your round, and the step-by-step maths of your biggest sale.

Every market has a seed. "Same market again" replays the exact same buyers, panics and bots, so you can try a different plan and compare. Share a market with its link, for example `#m=3-2026`.

## What each market teaches

| Market | Pool cash | Your bag vs. the pool | New idea |
| --- | --- | --- | --- |
| Deep pool | $266,667 | 15% | Price impact: one sale moves the price |
| Small coin | $80,000 | 50% | Panic: a sharp drop makes other holders sell too |
| Memecoin | $33,333 | 120% | Bots and slippage: a loose limit is room for a bot |

## The model

All of it is in [`js/engine.js`](js/engine.js), with no dependencies.

* **Pool:** constant product (coins × dollars stays the same), with a 0.3% fee that stays in the pool, the way classic AMM pools work.
* **Time:** 10 steps per second. In every step:
  * buyers drift back toward a fair price, and that fair price falls the more you have sold, because other traders notice a big seller;
  * small random trades happen, and now and then a big buyer;
  * on the small coin and the memecoin, a drop of more than 12% (10% on the memecoin) below the 8-second high can make another holder panic-sell.
* **Bot (memecoin only):** before your sale lands, it sells first and buys back right after. Its size is found by binary search, so that your sale gets exactly the minimum your max slippage allows (1%, 3% or 10%). That is how real sandwich bots size their trades.
* **Waiting:** a sale takes 0.3 seconds to go through. If the price moved past your limit in that time, the sale is cancelled: you keep the coins and pay a $0.10 network fee.
* **Seeds:** random numbers come from a seeded generator (mulberry32). The same number of draws happens every step, whatever you do, so the background market is identical on every replay.
* **Goals:** set from simulations of 150 markets per level. Dumping everything never reaches the goal. Twelve equal sales usually do, but on the memecoin only with a tight slippage limit.

What is simplified: the fair price, the buyer flow and the panic rule are game rules tuned to feel right. They are not fitted to real market data. Real coins often trade in several pools and in concentrated-liquidity pools, and network fees vary.

## Run it

```bash
git clone https://github.com/musnica-blockchain/liquidity-lab && cd liquidity-lab
npm run dev
```

Then open http://localhost:4321. There is no build step and no framework: plain HTML, CSS and JavaScript modules.

## Tests

```bash
npm install && npm test
```

* 12 engine tests: the pool maths, bigger sales getting worse prices, the same seed giving the same market, the whole bag always ending sold, patient selling beating dumping on every level, the bot taking more with a loose limit, cancelled sales giving the coins back, and the money adding up to $40,000.
* A browser test plays a full memecoin round at 360, 390, 768, 1024, 1280 and 1920 px wide. It checks for no sideways scroll, a Sell button that fits, a result screen and no console errors.

`node scripts/shots.js` regenerates the screenshots.

## Privacy

No accounts, cookies, analytics or third-party requests. Your best score per market stays in your own browser (localStorage). The font is self-hosted.

## License

MIT for the code (see `LICENSE`). Bricolage Grotesque font: SIL Open Font License 1.1 (`fonts/OFL.txt`).
