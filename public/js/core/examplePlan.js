/**
 * A worked example shown before the first generated plan, and served by the
 * API in demo mode (no GEMINI_API_KEY). Always labelled as an example in the UI.
 */
export const EXAMPLE_PLAN = Object.freeze({
  title: 'A severe-smog weekday for a Delhi family with an asthmatic child',
  summary:
    "Delhi's winter inversion traps traffic and crop-residue smoke near the ground until late morning, so the worst hours are before 10 am and after sunset. Move outdoor time into the early-afternoon window, keep the bedroom sealed with the purifier on, and swap the car commute for the metro to cut both what you breathe and what you add.",
  routine: [
    {
      time: '06:30',
      activity: 'Skip the morning walk; do 20 minutes of indoor yoga instead',
      exposure: 'low',
      why: 'The inversion is strongest at dawn. Exercising outdoors at this level means three to four times more PM2.5 inhaled per minute than resting indoors.',
    },
    {
      time: '07:45',
      activity: 'School walk with a fitted N95, on a lane away from the main road',
      exposure: 'medium',
      why: 'A well-sealed N95 filters about 95% of PM2.5. Moving 50 m away from heavy traffic can cut roadside exposure by around a third.',
    },
    {
      time: '08:30',
      activity: 'Take the metro instead of driving; wear the N95 on the platform',
      exposure: 'medium',
      why: 'Car cabins on recirculation still reach 60–80% of outside levels in stop-go traffic. The metro avoids about 4.8 kg CO₂ on a 40 km round trip.',
    },
    {
      time: '13:00',
      activity: 'Air the flat for 10 minutes only if the reading drops below 200',
      exposure: 'medium',
      why: 'The mixing layer is deepest after midday, so this is the cleanest window to clear indoor CO₂ and cooking fumes.',
    },
    {
      time: '16:00',
      activity: 'After-school play moves indoors',
      exposure: 'low',
      why: 'Children breathe more air per kilogram of body weight than adults, so indoor play saves the most dose for them.',
    },
    {
      time: '19:00',
      activity: 'Cook with the exhaust fan on and lids on pans',
      exposure: 'low',
      why: 'Frying without extraction can push kitchen PM2.5 above outdoor levels for 30–60 minutes.',
    },
    {
      time: '21:30',
      activity: 'Bedroom door shut, purifier on high for 30 minutes, then auto',
      exposure: 'low',
      why: 'You spend eight hours here. Getting this one room under 15 µg/m³ is the biggest dose cut of the day.',
    },
  ],
  indoor: [
    {
      title: 'Seal the bedroom window gaps',
      how: 'Foam weatherstrip and masking tape on the frame cost under ₹300.',
      impact: 'Drops air leakage from about 0.7 to 0.3 air changes per hour, which can halve the PM2.5 your purifier has to remove.',
    },
    {
      title: 'Size the purifier to the room',
      how: 'Aim for a clean-air delivery rate of at least five times the room volume per hour on severe days.',
      impact: 'A 14 m² bedroom needs about 200–300 m³/h. Below that the purifier runs all night and never reaches safe levels.',
    },
    {
      title: 'Build a box-fan filter for the living room',
      how: 'Tape MERV-13 filters to a 20-inch box fan (the Corsi–Rosenthal design uses four).',
      impact: 'Adds 300–600 m³/h of clean air for under ₹3,000, similar to a mid-range purifier.',
    },
    {
      title: 'Pause incense and mosquito coils during smog weeks',
      how: 'Use plug-in vaporisers or nets instead.',
      impact: 'One incense stick can add over 100 µg/m³ in a closed room, about as much as the outdoor air you are keeping out.',
    },
  ],
  swaps: [
    {
      from: 'Driving 40 km round trip',
      to: 'Metro plus feeder e-rickshaw',
      impact: 'Less exhaust on your street and less time in a cabin breathing it.',
      emissionCut: 'About 4.8 kg CO₂ and 0.5 g PM per day',
      effort: 'medium',
    },
    {
      from: 'Idling at school drop-off',
      to: 'Engine off, or walk the last 500 m',
      impact: 'Idling cars are the main source at school gates during drop-off.',
      emissionCut: 'About 0.15 kg CO₂ per 10 minutes of idling',
      effort: 'easy',
    },
    {
      from: 'Burning dry leaves in the society garden',
      to: 'Compost pit or municipal green-waste pickup',
      impact: 'Open burning is a large source right next to homes in winter.',
      emissionCut: 'Removes a smoke source beside your building',
      effort: 'easy',
    },
    {
      from: 'Diesel generator during power cuts',
      to: 'Inverter battery or rooftop solar with storage',
      impact: 'Generators emit fine particles at window height.',
      emissionCut: 'About 0.8 kg CO₂ for each hour it no longer runs',
      effort: 'hard',
    },
  ],
  community: [
    {
      title: "Start a residents' no-burning watch",
      how: 'Ask guards to stop leaf and garbage fires; they often light them for warmth, so provide an electric heater.',
      impact: 'Cuts one of the few sources a single building can control.',
    },
    {
      title: 'Agree a school smog protocol',
      how: 'Ask the PTA to move assembly and PE indoors above AQI 300 and to fit classroom purifiers.',
      impact: 'Children spend six hours at school; one protocol protects every family at once.',
    },
    {
      title: 'Report pollution through the Sameer app',
      how: 'Photograph construction dust and open burning and file a complaint with the location.',
      impact: 'Complaints are routed to local enforcement, and repeat sites get repeat inspections.',
    },
  ],
  watchFor: [
    'Your child needs the reliever inhaler more than usual or wakes at night coughing',
    'Wheezing, chest tightness or breathlessness at rest',
    'Chest pain, unusual tiredness or palpitations in older relatives',
    'Bluish lips or fingertips: seek emergency care',
  ],
});
