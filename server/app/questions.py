"""The question of the day. Everyone gets the same one, and it changes at midnight UTC."""

from datetime import date, timedelta

from .clock import now

QUESTIONS = (
    "What did you invent that nobody asked for?",
    "Why are you banned from the zoo?",
    "What is your worst excuse for being late?",
    "Which animal owes you money?",
    "What is really at the bottom of your bag?",
    "You have one superpower, but it's useless. What is it?",
    "What is the real reason the moon follows you?",
    "What job did you lose after ten minutes?",
    "What would you name your own planet?",
    "What did your houseplant say about you?",
    "Which fruit would win in a fight, and why?",
    "What is the strangest thing you keep in the fridge?",
    "You are king for one day. What is the first law?",
    "What did you do with the world's largest spoon?",
    "How did you become famous in a village of nine people?",
    "What is your pigeon's secret mission?",
    "What is the worst thing to shout in a library?",
    "What do you tell people your scar is from?",
    "What is the title of your terrible film?",
    "Which vegetable do you not trust?",
    "What happened the last time you cooked?",
    "What is your ridiculous world record?",
    "What does your left shoe think of your right shoe?",
    "What would a ghost complain about in your home?",
    "What is the one rule of your secret club?",
    "Why did the aliens bring you back?",
    "What is your fancy title, and what do you do all day?",
    "What was in the parcel you pretended wasn't yours?",
    "What would you sell from a very small shop?",
    "What is your signature dance move called?",
    "Which famous battle did you sleep through?",
    "What is the worst gift you ever gave a king?",
    "What do cats really do at night?",
    "What is your unlucky number, and what did it do?",
    "How did you lose a race against a snail?",
    "What would your statue be doing?",
    "What is the first line of your life story?",
    "What did the fortune teller refuse to tell you?",
    "Which sandwich describes your personality?",
    "What is the silliest thing you are afraid of?",
    "Why did your band break up?",
    "What is hidden behind your bookshelf?",
    "What would you do with a thousand rubber ducks?",
    "What is your evil plan, step one?",
    "What did you promise the dragon?",
    "Which holiday did you make up, and how is it celebrated?",
    "What is the worst superhero name you can think of?",
    "What did you find under the sofa cushions?",
    "How do you win an argument with a goose?",
    "What is your robot's biggest complaint?",
    "What would you put on your own banknote?",
    "What do you whisper to the fridge at midnight?",
    "Which door should nobody open?",
    "What is your perfectly normal hobby?",
    "Why were you thrown out of wizard school?",
    "What do you miss most about the year 3000?",
    "What is the secret ingredient?",
    "Who did you pretend to be at the wedding?",
    "What is the worst thing a parrot has repeated?",
    "What will the museum of you have in room one?",
)


def question_for(day: date) -> dict:
    # Steps of 7 so that neighbours in the list, which can be alike, are not neighbours in the week.
    return {"day": day.isoformat(), "text": QUESTIONS[day.toordinal() * 7 % len(QUESTIONS)]}


def still_open(day: date) -> dict | None:
    """Yesterday's question can still be answered, for anyone writing at midnight."""
    today = now().date()
    return question_for(day) if today - timedelta(days=1) <= day <= today else None
