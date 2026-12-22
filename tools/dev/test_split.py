#!/usr/bin/env python3
"""Sentence splitting of books read as printed (native.split_latin): English, German and French
text. One case: a text and the sentences it is to fall into. No model, no browser, nothing written."""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
import native  # noqa: E402

CASES = [
    # ---- what has always been so
    ("English plain", "We grow beans. They need water! Do you know? Yes.",
     ["We grow beans.", "They need water!", "Do you know?", "Yes."]),
    ("initials / names", "John Seymour, The Fat of the Land. J. R. R. Tolkien wrote it. Dr. Smith agreed.",
     ["John Seymour, The Fat of the Land.", "J. R. R. Tolkien wrote it.", "Dr. Smith agreed."]),
    ("e.g. i.e.", "Use a legume, e.g. beans or peas. That is, i.e. nitrogen fixers.",
     ["Use a legume, e.g. beans or peas.", "That is, i.e. nitrogen fixers."]),
    ("refs", "See Fig. 3 and p. 121. No. 5 is better.", ["See Fig. 3 and p. 121.", "No. 5 is better."]),
    ("decimals", "It costs 3.5 pounds. Then 4.25 more.", ["It costs 3.5 pounds.", "Then 4.25 more."]),
    ("closing quotes en", "He said, “Stop.” Then he left. “Why?” she asked. “No!” He ran.",
     ["He said, “Stop.”", "Then he left.", "“Why?” she asked.", "“No!”", "He ran."]),
    ("german quotes", "„Wo bist du?“ fragte er. „Hier.“ Sie lachte. Er sagte: „Komm!“ Dann ging er.",
     ["„Wo bist du?“ fragte er.", "„Hier.“", "Sie lachte.", "Er sagte: „Komm!“", "Dann ging er."]),
    ("german abbr", "Das ist z. B. ein Hund, d. h. ein Tier. Vgl. S. 12 und Abb. 3. Dr. Müller kam, usw. Er blieb.",
     ["Das ist z. B. ein Hund, d. h. ein Tier.", "Vgl. S. 12 und Abb. 3.", "Dr. Müller kam, usw.", "Er blieb."]),
    ("german ordinal", "Am 3. Mai fuhr er ab. Im XIX. Jahrhundert war das anders. Es war ruhig und das Wetter ist nicht schlecht. Er kam am 15. Oktober an.",
     ["Am 3. Mai fuhr er ab.", "Im XIX. Jahrhundert war das anders.", "Es war ruhig und das Wetter ist nicht schlecht.",
      "Er kam am 15. Oktober an."]),
    ("french", "« Il est parti. » Mme Verdurin riait. M. Swann, av. J.-C. Puis il revint ! Etait-ce vrai ? Oui… Elle sortit.",
     ["« Il est parti. »", "Mme Verdurin riait.", "M. Swann, av. J.-C. Puis il revint !", "Etait-ce vrai ?", "Oui…", "Elle sortit."]),
    ("french dialogue dash", "Il dit non. — Pourquoi ? demanda-t-elle. — Parce que.",
     ["Il dit non.", "— Pourquoi ? demanda-t-elle.", "— Parce que."]),
    ("ellipsis mid", "Well… maybe so. Wait... And then", ["Well… maybe so.", "Wait...", "And then"]),
    ("brackets", "(See below.) The next step follows. [Fig. 2.] Done.",
     ["(See below.)", "The next step follows.", "[Fig. 2.]", "Done."]),
    ("french sec", "Les animaux ont besoin d’un abri pour dormir au sec. Un tel abri est facile à faire.",
     ["Les animaux ont besoin d’un abri pour dormir au sec.", "Un tel abri est facile à faire."]),
    ("titles", "Mrs. Smith met St. Paul and Prof. Brown at Mt. Everest. They left.",
     ["Mrs. Smith met St. Paul and Prof. Brown at Mt. Everest.", "They left."]),
    ("units end sentence", "Cut it 12 cm. Then dig 5 ft. Deep holes are best.",
     ["Cut it 12 cm.", "Then dig 5 ft.", "Deep holes are best."]),
    ("pronoun me", "Give it to me. Then go.", ["Give it to me.", "Then go."]),
    ("german dies", "Er sagte dies. Dann ging er.", ["Er sagte dies.", "Dann ging er."]),
    ("question then quote en", "“Who is it?” “It is I.” He opened the door.",
     ["“Who is it?”", "“It is I.”", "He opened the door."]),
    ("german inverted guillemets", "Er ging. »Hallo«, sagte sie. Dann schwieg sie.",
     ["Er ging.", "»Hallo«, sagte sie.", "Dann schwieg sie."]),
    ("number start", "It ended in 1846. 12 men died. Prices rose 5%. 3 more years.",
     ["It ended in 1846.", "12 men died.", "Prices rose 5%.", "3 more years."]),
    ("no space glued", "p.121 and e.g.x and www.example.com are not breaks.",
     ["p.121 and e.g.x and www.example.com are not breaks."]),
    # ---- #9: what ends in an address, a domain or a file's name ends a sentence all the same
    ("url", "See https://example.com. Next sentence.", ["See https://example.com.", "Next sentence."]),
    ("domain", "Write to the office at example.com. Then wait.", ["Write to the office at example.com.", "Then wait."]),
    ("email", "Mail me at jo@example.org. Thanks!", ["Mail me at jo@example.org.", "Thanks!"]),
    ("file name", "Open notes.txt. Then save it.", ["Open notes.txt.", "Then save it."]),
    ("abbreviations with points still join", "He lives in the U.S. now, i.e. for good, or z.B. in Wien. Then he left.",
     ["He lives in the U.S. now, i.e. for good, or z.B. in Wien.", "Then he left."]),
    # ---- #10: a single letter (or a number in German) at the end of a sentence
    ("pronoun I", "It was I. He left.", ["It was I.", "He left."]),
    ("letter as a name", "Take vitamin C. The dose is small. Choose Plan B. Then wait.",
     ["Take vitamin C.", "The dose is small.", "Choose Plan B.", "Then wait."]),
    ("initials still join", "Written by J. Seymour and J. A. Smith. Edited by G. Le Bon. Good.",
     ["Written by J. Seymour and J. A. Smith.", "Edited by G. Le Bon.", "Good."]),
    ("german number ends a sentence", "Es waren 12. Alle kamen. Am 3. Mai fuhren sie ab. Er wohnte im 19. Jahrhundert dort.",
     ["Es waren 12.", "Alle kamen.", "Am 3. Mai fuhren sie ab.", "Er wohnte im 19. Jahrhundert dort."]),
    ("german ordinals still join", "Der Zug fuhr am 15. Oktober ab. Das war der 2. Platz. Dann kam er heim.",
     ["Der Zug fuhr am 15. Oktober ab.", "Das war der 2. Platz.", "Dann kam er heim."]),
    # ---- #11: brackets and quotes, ellipsis, French quotes within quotes
    ("abbreviation in brackets", "Use a legume (e.g.) Beans or peas. Read it (cf.) See the text.",
     ["Use a legume (e.g.) Beans or peas.", "Read it (cf.) See the text."]),
    ("abbreviation in quotes", "He was called \"Dr.\" Smith by all. Then he left.",
     ["He was called \"Dr.\" Smith by all.", "Then he left."]),
    ("ellipsis then a name", "I thought... Mary left. Then he came.", ["I thought... Mary left.", "Then he came."]),
    ("ellipsis then a sentence", "He paused… Then he went on. She sighed... The rain fell.",
     ["He paused…", "Then he went on.", "She sighed...", "The rain fell."]),
    ("french quote in a quote", "Il a dit : « Elle a répondu ‹ Oui. › » Puis il partit.",
     ["Il a dit : « Elle a répondu ‹ Oui. › »", "Puis il partit."]),
    ("french quote in a quote, nbsp", "Il dit : « Elle a dit ‹ Oui. › » Puis il partit.",
     ["Il dit : « Elle a dit ‹ Oui. › »", "Puis il partit."]),
]


def parts(t):
    return [t[s:e] for s, e in native.split_latin(t)]


class TestSplitLatin(unittest.TestCase):
    def test_cases(self):
        for name, text, want in CASES:
            with self.subTest(name):
                self.assertEqual(parts(text), want)

    def test_every_character_is_in_a_sentence_in_order(self):
        # (the spans are the text's own: no gap but spaces, no overlap, in order)
        for name, text, _ in CASES:
            with self.subTest(name):
                spans, last = native.split_latin(text), 0
                for s, e in spans:
                    self.assertGreaterEqual(s, last)
                    self.assertGreater(e, s)
                    self.assertEqual(text[last:s].strip(), "")
                    last = e
                self.assertEqual(text[last:].strip(), "")


if __name__ == "__main__":
    unittest.main(verbosity=1)
