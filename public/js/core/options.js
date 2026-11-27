/**
 * The profile vocabulary, shared by the form (to build controls) and the
 * server (to validate input). Keys are what travels over the wire; labels
 * are what people read and what the model sees.
 */

export const HOUSEHOLD = Object.freeze({
  children: 'Young children',
  elderly: 'Someone over 65',
  respiratory: 'Asthma or COPD',
  heart: 'Heart condition',
  pregnancy: 'Pregnancy',
  pets: 'Pets',
});

export const COMMUTE = Object.freeze({
  car: 'Car (petrol or diesel)',
  ev: 'Electric car',
  twoWheeler: 'Two-wheeler',
  metro: 'Metro or train',
  bus: 'Bus',
  active: 'Walk or cycle',
  remote: 'Work from home',
});

export const HEATING = Object.freeze({
  electric: 'Electric heater',
  heatPump: 'Heat pump or AC',
  gas: 'Gas heater',
  kerosene: 'Kerosene heater',
  solidFuel: 'Wood, coal or angithi',
  none: 'No heating',
});

export const COOKING = Object.freeze({
  lpg: 'LPG or piped gas',
  induction: 'Induction or electric',
  biomass: 'Wood or biomass',
  kerosene: 'Kerosene',
});

export const OUTDOOR = Object.freeze({
  morning: 'Morning walk or run',
  evening: 'Evening walk or sport',
  kidsPlay: 'Children play outside after school',
  rarely: 'Rarely outdoors',
});

export const LIMITS = Object.freeze({
  cityMax: 80,
  notesMax: 500,
  questionMax: 600,
  historyTurns: 8,
  historyTextMax: 2000,
  planSummaryMax: 1000,
  commuteMinutesMax: 240,
  readingMax: { in: 500, us: 500, pm: 1500 },
});
