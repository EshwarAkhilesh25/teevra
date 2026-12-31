# Teevra

**Live: https://teevra-eshwar.vercel.app** (the free server sleeps when nobody is there, so the first visit can take a minute or two)

A live ride app for a whole city. More than a thousand cabs and autos drive through a glowing 3D Hyderabad, and you can ride in one, drive one or run them all. It works on a phone like an app, and on a computer.

Behind the lights is the hard part: several servers decide every second who picks up whom, no driver is ever promised twice, and every ride goes on when a server dies.

![The opening page, with Charminar at night](docs/opening.webp)

| Book | Ride | Drive |
|---|---|---|
| ![Choosing between an auto and a cab](web/public/handbook/plan.webp) | ![Following the car](web/public/handbook/riding.webp) | ![A request with a countdown](web/public/handbook/offer.webp) |

## Why, when there are Uber and Ola?

Teevra doesn't compete with them. It was built to solve the problem in their engine room and to show the solution at work: thousands of cars move at once, so who should pick up whom, so that everybody together waits as little as possible?

The landmarks, main roads, lakes and the river are Hyderabad's. The small streets are generated, and the drivers and passengers are simulated. The system that runs them is real, and written from scratch.

## What it does

- **Chooses for everybody at once.** The nearest car isn't always the right one, because somebody else may need it more. The Hungarian algorithm finds the best combination every second.
- **Finds real routes** with A* on a graph of 2,200 junctions, around jams, rain and closed streets.
- **Runs on several servers.** Each looks after some zones of the city. If one dies, the others take over within seconds.
- **Never books a driver twice.** Partial unique indexes and conditional updates in PostgreSQL decide every race.
- **Raises prices where cars are scarce**, for each of about 300 hexagons, and lets them glide back.
- **Lets you play with it.** Start the rush hour, let it rain, close a bridge over the Musi, or crash a server.

![The control room during rush hour](web/public/handbook/control.webp)

## Try it

You need JDK 21 to 24 and Node.js 22 or later:

```bash
./gradlew bootTestRun     # on Windows, double-click run-demo.bat
```

This starts three servers, a load balancer, a temporary database and the city. Open http://localhost:8090. Create an account, or sign in with one of the demo accounts listed on the sign-in page: `eshwar@example.com` (passenger), `akhilesh@example.com` (driver) or `chowdary@example.com` (control room), all with the password `demo-password`.

**On your phone:** double-click `run-demo-phone.bat`, or set `TEEVRA_PHONE=1` before the command above. Then scan the code at the end of the first page with a phone in the same Wi-Fi. This opens the demo to your whole network, so use it only at home.

The city runs fifteen times faster than real life, so a ride of thirty minutes takes two. The guide at http://localhost:8090/handbook explains everything with pictures.

**To see what makes it special:** open the control room in one window and book a ride in another. Then, in the control room, open **Servers** and crash one while you are riding.

## How it works

```mermaid
flowchart LR
    P([Phones and<br/>browsers]) <-->|WebSocket| LB{{Load balancer}}
    LB <--> S1[Server 1<br/>zones 1, 4, 7, 10]
    LB <--> S2[Server 2<br/>zones 2, 5, 8, 11]
    LB <--> S3[Server 3<br/>zones 3, 6, 9, 12]
    S1 <-->|car positions,<br/>signals| S2 <--> S3
    S1 & S2 & S3 -->|trips, leases,<br/>who won a race| DB[(PostgreSQL)]
```

1. A passenger asks for a price. The server finds the route and saves a quote, which is valid for two minutes.
2. The request goes to the zone where the passenger waits. Once a second, the server that owns the zone collects everybody who is waiting, finds free cars nearby with the hexagon grid, works out the driving times and solves the assignment.
3. Each driver gets an offer. The database accepts it only if the driver is still free and the server still owns the zone.
4. Positions of all cars travel twice a second, ten bytes per car, straight from server to server and on to every screen. They never touch the database on this way.

The full story, with the alternatives that were considered, is in [docs/DESIGN.md](docs/DESIGN.md).

```text
src/main/java/com/eshwarakhilesh/teevra
├── city        the map of Hyderabad, routes, traffic, hexagons
├── dispatch    who picks up whom, positions of cars, zones and their owners
├── trips       a ride from the quote to the rating, prices, drivers
├── live        WebSockets, and messages between the servers
├── simulation  drivers and passengers who bring the city to life
├── control     the control room and its checks
└── accounts    sign-in and security rules
web/src
├── city        the 3D city in three.js, with its own shaders and landmarks
├── pages       opening page, passengers, drivers, control room, guide
└── ui          sheet, tabs, rolling numbers, slide to book
src/test/.../lab   the demo: cluster and load balancer
```

## Run it with Docker

```bash
cp .env.example .env      # then fill in both values
docker compose up --build
```

nginx, three servers and PostgreSQL start, and Teevra is at http://localhost:8080. Create an account to ride or drive. For the control room, register as a passenger and make the account a controller:

```bash
docker compose exec database psql -U teevra -c \
  "update accounts set role = 'CONTROLLER' where email = 'you@example.com'"
```

| Variable | Default | Meaning |
|---|---|---|
| `DB_PASSWORD` | required | Database password |
| `CLUSTER_SECRET` | required | Lets servers recognise each other |
| `DATABASE_URL` | none | Address, user and password in one, `postgresql://user:password@host/name`. Replaces the three others |
| `DB_URL`, `DB_USERNAME` | `…localhost:5432/teevra`, `teevra` | Database address and user |
| `SERVER_NAME` | host name | Must be different for each server |
| `SERVER_URL` | `http://localhost:8080` | Where the other servers reach this one |
| `SIMULATION` | `true` | Simulated drivers and passengers. They also move the cars of real drivers |
| `WEB_URLS` | none | If the page is hosted elsewhere: its addresses, separated by commas |
| `DEMO_ACCOUNTS` | `false` | Creates and shows accounts that anybody may use |
| `MAX_DRIVERS` | `3000` | The most simulated drivers that the control room may ask for |
| `COOKIE_SECURE` | `false` | Set to `true` when served over HTTPS |

Phones can install Teevra as an app where it is served over HTTPS. Your load balancer must not pass on `/internal/` and `/actuator/`, see [nginx.conf](nginx.conf).

## Put it on the internet

The page can live on Vercel, the server on Render and the database on Neon. All three have free plans:

1. **Neon:** create a project in Singapore and copy its connection string.
2. **Render:** choose *New*, then *Blueprint*, and pick this repository. [render.yaml](render.yaml) describes the server. Enter the connection string as `DATABASE_URL`.
3. **Vercel:** import this repository and set the *Root Directory* to `web`. [web/vercel.json](web/vercel.json) does the rest.

If Render or Vercel give you other addresses than `teevra-eshwar`, change them in both files. Requests go through Vercel, so the session cookie stays with the page. Vercel doesn't pass on WebSockets, so the live connection goes straight to the server. The browser sends no cookie there, so the page brings a signed ticket that is valid for 30 seconds.

A free server sleeps when nobody uses it, and needs a few minutes to wake up.

## Tests

```bash
./gradlew build
```

40 tests: 29 in Java and 11 in TypeScript. They start real servers with a real PostgreSQL, and nothing is mocked. Among them:

- routes compared with the simplest algorithm that is certainly right, for hundreds of random pairs
- assignments compared with trying every combination
- many passengers and servers fighting for the same driver: exactly one wins
- a server that lost its zone without noticing can't assign anybody
- a server is killed in the middle of a ride: the ride is completed, and all checks stay at zero

## Measured

Three servers, the database and the simulated city shared one machine with two processor cores. The figures are for five minutes each, in the city's own time.

| Cars | Requests per second | Until pickup | Slowest decision | Waiting saved | Mistakes |
|---|---|---|---|---|---|
| 1,200 | 8 | 4.6 min | 6 ms | 1.4% | 0 |
| 3,000 | 20 | 2.7 min | 6 ms | 0.3% | 0 |
| 3,000 | 28 | 3.1 min | 11 ms | 1.5% | 0 |

"Waiting saved" compares choosing for everybody at once with giving each passenger the nearest car in turn. While many cars are free, the simple method is nearly as good. When cars become scarce, choosing well matters more: in a rainy rush hour, 3.1% were saved.

## Known limits

- The map is a model. Main roads and landmarks are right to within a few hundred metres, small streets are invented, and buildings are not those of the real city.
- Positions of cars are simulated. A version for real drivers would take them from their phones.
- Every screen receives all cars. That is fine for a city with 3,000 of them. For 100,000, a screen should only get what it shows.
- Nobody pays. There is no connection to a bank.

## License

MIT, see [LICENSE](LICENSE). The font Saira is under the SIL Open Font License, and three.js under MIT.
