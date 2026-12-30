"""The writers' swipe file: the mechanisms behind good headlines, each with original lines for made-up products.

A model copies the level of what it is shown and is bad at "be witty", but good at "build this again for another product" -
so each mechanism says how it is put together. A brief never sees examples from its own category (the line would be
lifted). The client's own picks in the Edit Room join in as their taste."""
import json
import random
import re

from .. import store

# name: (how to build it, [(product, line)])
MECHS = {
    "caught": ("Name the exact small thing the reader does because of the problem - so precisely they feel seen. Nothing else.", [
        ("smart door lock", "You locked it. You know you locked it. Did you lock it?"),
        ("dental clinic", "You've read this far with your tongue on that tooth."),
        ("eyewear", "You waved back. They were waving at someone behind you."),
        ("parking app", "You found the restaurant in two minutes. You've been parking for twenty."),
        ("tax filing", "That PDF has been open since June.")]),
    "survivor": ("Something goes wrong for the person; then say the product came through it. Two short sentences, same verb.", [
        ("wrinkle-free shirt", "Slept in the cab. The shirt didn't."),
        ("waterproof watch", "You panicked. The watch had been swimming for an hour."),
        ("thermos", "The meeting ran two hours over. The coffee is still too hot."),
        ("fitted bedsheet", "You moved all night. The sheet stayed.")]),
    "famous last words": ("Quote a thing people really say about the problem (an excuse, a promise, a lie). Then one dry beat of what really happened.", [
        ("cloud backup", "\"I'll back it up this weekend,\" said everyone, once."),
        ("delivery tracking", "\"Five minutes away,\" he said, still in the shower."),
        ("repair service", "\"It's a ten-minute fix,\" said the video. That was Sunday."),
        ("resume builder", "\"Proficient in Excel.\" We both know."),
        ("exam prep", "\"I haven't studied at all,\" said the topper.")]),
    "wrong suspect": ("Point at what people usually blame for the problem, and clear its name - the reader works out the real culprit.", [
        ("mattress", "You've been blaming the pillow. The pillow is innocent."),
        ("password manager", "Nobody hacked you. Your password is your dog's name."),
        ("water purifier", "It wasn't the pani puri. Your tap has a past."),
        ("hot sauce", "Dinner was fine. Fine was the problem.")]),
    "already solved": ("Skip the benefit; show a tiny thing in life that has changed because of it, as if it were nothing.", [
        ("electric scooter", "Petrol prices changed again? You'll have to tell us."),
        ("home-cooked tiffin", "The dabba came back empty. The colleague came back twice."),
        ("noise-cancelling headphones", "Your neighbour bought a drum kit. Good for him."),
        ("non-stick pan", "The egg left on its own."),
        ("kids' learning app", "He explained fractions to his grandmother. She asked for homework.")]),
    "go on": ("Dare the reader to do the risky or lazy thing the product makes safe. Short, calm, no reason given.", [
        ("stain remover", "White shirt. Butter chicken. Go on."),
        ("umbrella", "Wear the suede ones."),
        ("spare-key service", "Slam the door. We'll wait."),
        ("late-night pharmacy", "Have the fever at 2 AM. We're up."),
        ("concealer", "Watch one more episode.")]),
    "polite truth": ("State the uncomfortable truth of the old way in a flat, polite voice. Understate it.", [
        ("helmet", "It will ruin your hair. That is the good outcome."),
        ("gym", "You have now paid for eleven months of not going."),
        ("packers and movers", "Your friends promised to help you move. It's Saturday. Call them."),
        ("laundry service", "The chair in your bedroom would like to be a chair again."),
        ("used cars", "\"Driven only on Sundays, by a doctor.\" Here's the service record instead.")]),
    "we admit it": ("The brand admits a small human flaw (the buyer's or its own), and the admission turns out to be the selling point.", [
        ("socks", "You'll lose one. We sell them in threes."),
        ("plant shop", "Comes with a care card, for when you forget it's alive."),
        ("health insurance", "Read the fine print. It's the same size as the rest."),
        ("women's jeans", "Front pockets. Real ones. We know."),
        ("language app", "You won't be fluent by Friday. You will order the right soup.")]),
}
# what the director kept and killed in earlier meetings (product, kept, killed): the judges learn taste from these, not from rules
MEETINGS = [
    ("dental clinic teeth dentist appointment", [
        "You have read four articles about fillings and booked zero.", "You say the dentist in January. It's November now.",
        "The drill was never the scary part. The wait was.", "Your boss never knew you were at the dentist.",
        "You treat the dentist like a project you will start Monday."], [
        ("Zero pain. Zero wait.", "a checklist, any clinic"), ("You keep procrastinating. We keep showing up.", "scolds, vague"),
        ("The chair was empty. So were your excuses.", "sounds clever, means little"), ("Your calendar says busy, your mouth says help.", "forced"),
        ("Painless check-ups that fit your schedule.", "a brochure")]),
    ("chai tea coffee sachets drink", [
        "Your roommates judge the tea, but they drink yours every time.", "You are drinking hot water and calling it a break.",
        "\"I'll make proper chai on Sunday,\" said everyone, once.", "The canteen queue is just unpaid overtime.",
        "Your mother says it's not real chai. She's on her second cup."], [
        ("The tapri taste, minus the twenty-minute wait.", "benefit stated plainly"), ("Thirty seconds of dignity.", "abstract"),
        ("That 3 PM fog cracks after one pour.", "nobody talks like this"), ("The kettle broke again. The sachet didn't.", "illogical: it needs hot water"),
        ("Your mess chai tastes like punishment. This tastes like freedom.", "melodrama")]),
    ("job search hiring resume career", [
        "You've refreshed the tab forty times. The same ten jobs.", "\"We'll get back to you,\" they said, in March.",
        "Three interviews, one assignment, and then their silence.", "You applied to the same company twice. So did you, last week."], [
        ("Your resume is fine. Your scrolling isn't.", "scolds"), ("Swipe right on your future.", "ad-speak"),
        ("Find jobs that fit, faster.", "benefit stated plainly"), ("The recruiter ghosted. Your matches didn't.", "empty twist")]),
    ("tourist guide heritage monument travel tour history", [
        "Your kid asks who built it and you just say the Mughals.", "The guide is waiting for the group. You are not a group.",
        "Your uncle has explained this fort twice. Two different kings.", "You took forty photos of a plaque you will never read."], [
        ("History, at your pace.", "any tour app"), ("The statue whispers in your language.", "poetic nonsense"),
        ("The monument is old. Your tour isn't.", "empty contrast"), ("Scan, walk, listen.", "a checklist")]),
    ("shirt clothes cotton fashion wear", [
        "Slept in the cab. The shirt didn't.", "You've been adjusting that collar since the lift.",
        "Four shirts on the chair. You wear the same one.", "Your daughter wiped her hands on it. It's still your best one."], [
        ("All-day comfort for busy dads.", "a brochure"), ("Soft is a feeling.", "abstract"), ("Where comfort meets chaos.", "ad-speak"),
        ("Your shirt squeaks. Ours doesn't.", "nonsense")]),
    ("money budgeting savings bank finance", [
        "Your salary came on the 1st. It left on the 4th.", "You checked the menu's right side first.",
        "You have eleven subscriptions and can name three."], [
        ("Take control of your money.", "any app"), ("Your wallet is crying.", "objects with feelings"), ("Save smart. Live more.", "slogan mush")]),
]
TAGLINES = """kept: "Kitchen's closed. We're not." (late-night noodles) / "Actually on time." (dentist) / "Your desk just became a tapri." (chai) /
"Come as you slept." (wrinkle-free shirts) / "Ask it anything. It was there." (heritage guide) / "Keep the change. Literally." (saving app)
killed: "Zero pain. Zero wait." (checklist) / "Peace of mind, booked." (abstract) / "Tapri taste. Thirty seconds." (spec) / "Brew the soul." (mush) /
"Your break, minus the lines." (nobody says this) / "Comfort, redefined." (ad-speak)"""

STOP = set("the a an and or but to of in on at for with is are it its it's you your you're we our i my that this has have had was were be been "
           "not no so as by from out up just will would they them their he she his her who what when still now".split())


def meeting(brief: dict) -> str:
    """Kept and killed lines for other products, never this one's category."""
    about = set(words(f"{brief.get('product', '')} {brief.get('truth', '')}")) - STOP
    others = [m for m in MEETINGS if not set(m[0].split()) & about]
    return "\n".join(f"{m[0].split()[0].upper()}\n  kept: " + " | ".join(m[1][:4]) + "\n  killed: " + " | ".join(f"{x} ({why})" for x, why in m[2][:4])
                     for m in random.sample(others, min(2, len(others))))


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", (text or "").lower().replace("’", "'"))


def pick(brief: dict, names: tuple) -> str:
    """The chosen mechanisms with examples from other categories only."""
    about = set(words(f"{brief.get('product', '')} {brief.get('truth', '')}")) - STOP
    out = []
    for m in names:
        how, ex = MECHS[m]
        ex = [x for x in ex if not (set(words(" ".join(x))) - STOP) & about] or ex[:1]
        out.append(f'"{m}" - {how}\n' + "\n".join(f"    ({p}) {line}" for p, line in random.sample(ex, min(3, len(ex)))))
    return "\n".join(out)


_sets = [set(zip(w, w[1:], w[2:], w[3:])) | ({tuple(w)} if len(w) < 5 else set()) for w in [words(x[1]) for _, ex in MECHS.values() for x in ex] + [words(x) for m in MEETINGS for x in m[1]]]


def lifted(line: str) -> bool:
    """The model copied one of the examples instead of learning from it."""
    w = words(line)
    grams = set(zip(w, w[1:], w[2:], w[3:])) | {tuple(w)}
    return any(grams & s for s in _sets)


def taste(brand: str, n: int = 6) -> str:
    """Headlines this client chose or wrote themselves, and the ones they passed over: their taste, in their own clicks."""
    picks = store.line_picks(brand, n)
    if not picks:
        return ""
    return ("WHAT THIS CLIENT LIKES (they chose the first line over the second - learn the taste, don't reuse the words):\n" +
            "\n".join(f"chose: {json.dumps(p['chosen'], ensure_ascii=False)} over: {json.dumps(p['passed'], ensure_ascii=False)}" for p in picks))
