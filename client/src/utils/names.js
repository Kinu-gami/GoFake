import { LIMITS } from '../constants.js';

const TITLES = 'Captain Sir Lady Doctor Professor Baron Baroness Auntie Uncle Count Countess DJ Lord Chef Princess Colonel Detective Grandpa Nurse Pilot Duke Duchess Judge Mister Madame'.split(' ');
const THINGS = 'Noodle Spoon Pickle Waffle Potato Mango Samosa Wobble Penguin Biscuit Turnip Sock Banana Goose Pigeon Dumpling Cactus Teapot Muffin Papaya Walrus Bubbles Meatball Pancake Toaster Llama Cabbage Doughnut Squid Puddle'.split(' ');
const JOBS = 'Lawyer Wizard Dentist Ninja Pirate Plumber Astronaut Inspector Whisperer Tycoon Barber Poet'.split(' ');
const HABITS = 'SleepsAtWork LostMyKeys AteTheCake NeverOnTime TalksToPlants FakeItAgain NotTheTwin ForgotMyName TotallyReal OnlyHereToNap'.split(' ');

const DESCRIPTIONS = [
  'Retired pirate. Afraid of water.',
  'World champion in finding the remote. Twice.',
  'I invented Tuesdays. You are welcome.',
  'Professional cloud inspector, weekends only.',
  'Has three passports and no idea why.',
  'Part-time wizard, full-time nap enthusiast.',
  'I once beat a pigeon at chess. It cried.',
  'Heir to a very small biscuit fortune.',
  'Speaks nine languages, all of them made up.',
  'Used to be a statue. Got bored.',
  'Famous in a village that does not exist.',
  'Wanted in two countries for bad singing.',
];
const LOCATIONS = [
  'Under your sofa',
  'The moon, left side',
  'Back row of the cinema',
  'A castle made of toast',
  'Somewhere with snacks',
  'Atlantis, second floor',
  'Between two pillows',
  'Platform 9 and a bit',
  'The last page of a book',
  'Inside the fridge light',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const RECIPES = [
  () => pick(TITLES) + pick(THINGS),
  () => pick(TITLES) + pick(THINGS),
  () => pick(THINGS) + pick(JOBS),
  () => `DefinitelyA${pick(THINGS)}`,
  () => pick(THINGS) + pick(HABITS),
];

/** A funny name, different from the last one. */
export function suggestName(last) {
  const name = pick(RECIPES)();
  return name === last || name.length > LIMITS.USERNAME_MAX ? suggestName(last) : name;
}
export const suggestDescription = () => pick(DESCRIPTIONS);
export const suggestLocation = () => pick(LOCATIONS);
