# How Teevra works, and why

## The problem

A city has hundreds of people waiting and thousands of cars moving. Every second, somebody must decide who picks up whom. The decision has to be good for everybody, it has to be made on several machines at once, and it must never promise the same driver to two people.

## The city

The map starts as a regular grid. The main roads, entered by their coordinates, pull the closest crossings onto themselves, and the small streets in between relax like a net. Lakes and the river erase whatever would cross them, except for the main roads, which become bridges. The generator always gives the same result, so every server draws its own copy and none has to be loaded or kept in step.

*Considered:* real map data from OpenStreetMap. It would be more exact, but it needs an import of several hundred megabytes, and it hides the interesting part, the graph, behind a tool.

**Routes** use A* with the straight-line distance at the highest speed as its estimate. The estimate is never too high, so the result is always the fastest way. "How far are these eight drivers from this passenger?" is answered by one Dijkstra search that starts at the passenger, instead of eight searches.

**Nearby cars** are found with hexagons. All neighbours of a hexagon are equally far away, so searching ring by ring is close to searching in circles. The search stops when nothing in the next ring can be closer than what was found.

## Who picks up whom

Giving each passenger the nearest car, one after the other, lets the first passenger take the only car that the second could have had. Teevra collects requests for one second and then solves the *assignment problem* with the Hungarian algorithm, in the shortest-path form of Jonker and Volgenant. Each passenger brings their eight nearest drivers.

- Long waits count: every second already waited lowers a passenger's cost, so nobody in a quiet corner is passed over forever.
- Real drivers get a head start of ten minutes over simulated ones, because waiting for a ride is no fun.
- The control room compares each round with the simple method and shows what was saved. Only rounds in which everybody got a car are counted, otherwise the comparison would be unfair.

*Considered:* a larger window than one second. It saves more waiting on paper, but people see nothing happen for longer.

## Several servers

The city has twelve zones. A server *leases* some of them for three seconds at a time and renews the leases every second. A thirteenth lease decides who runs the simulation.

What if a server is only slow, not dead, and still believes it owns a zone? Each lease has an **epoch**, a number that grows with every new owner. Whoever wants to assign a driver sends the epoch along, and the database refuses an old one. So the worst that a confused server can do is nothing.

*Considered:* ZooKeeper or etcd for the leases. They are made for this, but the database is needed anyway, and its row locks and clock are enough for a dozen leases.

## No driver is promised twice

Three things make sure of it, each of them alone in the database, where all servers meet:

1. A partial unique index allows only one open trip per driver, and one per passenger.
2. Every step of a trip is a conditional update, such as "make it ASSIGNED if it is still OFFERED to this driver". If two servers try, one of them changes nothing and learns that it was late.
3. Each step also writes an event in the same transaction, which makes the checks below possible.

Every ten seconds, the **audit** searches all records for drivers with two rides, records that contradict each other and rides that skipped a step. The control room shows the numbers. They must be zero, and the tests insist on it, too.

## Positions

3,000 cars report twice a second. Writing this to the database would be 6,000 updates per second that nobody needs a moment later. Instead, the server with the simulation sends one binary frame, ten bytes per car, directly to the others, and each passes it on to its screens. Every three seconds, positions are saved in one statement, only so that a new owner knows where to continue.

If a frame is lost, the next one replaces it. That is why positions may travel this way and trips may not.

*Considered:* Redis or Kafka between the servers. For a few servers and one message every half second, a direct HTTP request is simpler and quicker, and there is one thing less that can fail.

## Prices

Each hexagon compares how many people wanted a car lately with how many are free there and next door. The factor moves only a third of the way each time, so prices glide. A quote is saved with its price for two minutes, and the ride costs exactly that, whatever happens to prices meanwhile.

## The simulation

It uses the same service as everybody else and has no shortcuts. It also keeps nothing important to itself: twice a second it reads from the database what each driver should be doing. If its server dies, the next owner reads the same and goes on. In the test, a passenger is in the car while this happens, and still arrives.

## The interface

It is made for a phone first: a sheet that follows the thumb, tabs at the bottom, a button that is slid and not pressed by accident, safe areas and vibration. Larger screens get the same parts at the side.

The city is drawn with three.js. All cars are drawn in three calls, all 11,000 houses in one. Between two frames from the server, each car glides to where it was last seen, so it lags half a second behind but never jumps. Light comes from small shaders: windows that go on and off, water that carries the lights of the shore, a route that draws itself. The app measures its own speed and gives up glow and then sharpness if a device can't keep up. People who asked their system for less motion get a city that stands still where it can.

## Security

- Passwords are hashed with BCrypt. After eight failed attempts, an address has to wait.
- Sessions live in the database, in cookies that scripts can't read. Every change needs a CSRF token.
- WebSockets show other people's trips to nobody. Passengers see their own, drivers what they are offered, and only controllers the whole.
- Nobody can register as a controller.
- Servers prove themselves to each other with a secret, and answer "not found" to anybody else.

## What I would do next

- Take positions from the phones of real drivers, and send each screen only the hexagons it shows.
- Move trips of past days to a table of their own.
- Learn from the past where people will ask next, and send free drivers there early.
