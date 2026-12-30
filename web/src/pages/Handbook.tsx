import { useEffect, type ReactNode } from "react";
import type { Me } from "../api";
import { Link } from "../ui/kit";
import { Mark } from "../ui/Shell";

type Chapter = { id: string; title: string; picture: string; tall?: boolean; alt: string; intro: string; steps: ReactNode[]; tip?: string };

const CHAPTERS: Chapter[] = [
  {
    id: "map", title: "Find your way around", picture: "city", alt: "Hyderabad at night with Charminar, glowing streets and cars",
    intro: "The map is the same for passengers, drivers and the control room.",
    steps: [
      <>Drag with one finger, or the left mouse button, to move.</>,
      <>Pinch or scroll to come closer. The names of landmarks appear when you are near.</>,
      <>Turn two fingers, or drag with the right mouse button, to look from another side.</>,
      <>On a phone, pull the sheet at the bottom up or down to see more of it or of the city.</>,
    ],
    tip: "The city runs fifteen times faster than real life. A ride of thirty minutes takes two.",
  },
  {
    id: "ride", title: "Book a ride", picture: "plan", tall: true, alt: "The sheet with two places, prices for an auto and a cab, and the route on the map",
    intro: "You see the price before you decide, and it doesn't change afterwards.",
    steps: [
      <>Create an account with <b>Get started</b>, or try it at once as a <b>Passenger</b>.</>,
      <>Press the search field and type a place, choose one from the list, or press the map.</>,
      <>Choose an <b>auto</b> or a <b>cab</b>. You see how far away the nearest one is.</>,
      <>Check both places. You can change or swap them. Then slide the button to the right to book.</>,
    ],
    tip: "If many people around you want a car, prices rise for a while. Starting a few streets away can be cheaper.",
  },
  {
    id: "follow", title: "Follow your car", picture: "riding", tall: true, alt: "A ride underway, with the time left, the driver and the plate",
    intro: "The camera drives along behind your car.",
    steps: [
      <>The sheet shows your driver, the number plate and how long it still takes.</>,
      <>You can look around freely. <b>Follow the car</b> brings you back.</>,
      <>Changed your mind? You can cancel until you get in.</>,
      <>After you have arrived, rate your driver. Under <b>Trips</b>, you find all rides with their receipts, and can book them again.</>,
    ],
  },
  {
    id: "drive", title: "Work as a driver", picture: "offer", tall: true, alt: "A request with its price inside a countdown",
    intro: "You compete with more than a thousand simulated colleagues.",
    steps: [
      <>Create an account and choose <b>I want to drive</b>, or try it at once as a <b>Driver</b>. Then go online.</>,
      <>While you are free, press the map to drive to a busier place. Glowing towers show where prices are high.</>,
      <>A request shows the price and the way. Press <b>Accept</b> before the ring closes.</>,
      <>The car drives by itself. What each ride brought is listed under <b>Earnings</b>.</>,
    ],
    tip: "If you don't answer at all, you are taken offline, so that passengers don't wait for somebody who isn't there.",
  },
  {
    id: "control", title: "Run the city", picture: "control", alt: "The control room with numbers, levers and glowing towers where prices rise",
    intro: "Here you decide what kind of night it is.",
    steps: [
      <>On the first page, press <b>Control room</b>.</>,
      <>Switch on <b>Rush hour</b> or <b>Heavy rain</b> and watch the time until pickup.</>,
      <>Move the sliders to send out more drivers or let more people ask for a ride.</>,
      <>Press <b>Close a street</b> and then a street on the map. A bridge over the Musi has the greatest effect.</>,
    ],
  },
  {
    id: "crash", title: "Crash a server", picture: "zones", alt: "Hyderabad divided into zones, each in the colour of its server",
    intro: "Each part of the city is looked after by one server. See what happens when it dies.",
    steps: [
      <>In the control room, open <b>Servers</b>. The map shows who looks after which zone.</>,
      <>Press <b>Crash</b> next to one of them. Its zones turn red.</>,
      <>After about three seconds, they take the colours of the other servers.</>,
      <>Press <b>Start</b>. The server comes back and gets a fair share again.</>,
    ],
    tip: "Below the servers, you can read whether anything went wrong. It is checked every ten seconds.",
  },
  {
    id: "install", title: "Put it on your phone", picture: "home", tall: true, alt: "The opening page of Teevra on a phone",
    intro: "Teevra is made for phones first and can be installed like an app. You can also change between passenger, driver and control room under You.",
    steps: [
      <>For the demo, start <b>run-demo-phone</b> instead of <b>run-demo</b>. Windows may ask whether other devices in your network may connect.</>,
      <>Scroll to the end of the first page on your computer and scan the code with your phone.</>,
      <>Where Teevra is served over HTTPS, your browser offers to install it. You find this under <b>You</b>, too.</>,
    ],
  },
];

export function Handbook({ me }: { me: Me | null }) {
  useEffect(() => { document.title = "Teevra Guide"; scrollTo({ top: 0, behavior: "instant" }); }, []);
  return (
    <div className="guide">
      <header><Link href="/" aria-label="Teevra"><Mark /></Link><Link href="/" className="button small">{me ? "Back to the city" : "Open the city"}</Link></header>
      <main>
        <h1>Teevra guide</h1>
        <p className="lead">How to ride, drive and run Hyderabad, in seven short chapters.</p>
        <nav aria-label="Chapters">{CHAPTERS.map((chapter) => <a key={chapter.id} href={`#${chapter.id}`}>{chapter.title}</a>)}</nav>
        {CHAPTERS.map((chapter) => (
          <section key={chapter.id} id={chapter.id} className={chapter.tall ? "tall" : ""}>
            <img src={`/handbook/${chapter.picture}.webp`} width={chapter.tall ? 780 : 1280} height={chapter.tall ? 1560 : 760} loading="lazy" alt={chapter.alt} />
            <div><h2>{chapter.title}</h2><p>{chapter.intro}</p><ol>{chapter.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>{chapter.tip && <p className="tip">{chapter.tip}</p>}</div>
          </section>
        ))}
      </main>
    </div>
  );
}
