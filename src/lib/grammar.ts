/**
 * Grammar notes given to the AI translator alongside the dictionary entries and
 * example sentences. Each point was checked against the 2019 Kisseberth lexicon
 * and the community word list; a speaker should still confirm them.
 */
export const GRAMMAR_NOTES = `Chimini (Chimiini, Bravanese) is the Bantu language of Brava (Miini), Somalia, closely related to Swahili, with many Arabic and Somali loanwords and some Italian ones.

Spelling. Two spellings appear in the sources:
- Community spelling (the app's word list): "tr" for the dental t (muntru 'person', Ntratru 'three'), "ŕ" for the retroflex r/l (Mbiŕi 'two', Nkuŕu 'big'), "ñ" or "ń" for ny, "dh" for ð, "x" for Arabic ḥ, "c" for Arabic ʿayn, accents mark stress.
- Kisseberth's spelling (the example sentences): plain t (tatu 'three'), l (mbili, nkʰulu), ð, ʰ for aspiration (muuntʰu, waantʰu), ’ for a glottal stop, doubled vowels for long vowels, "/" between phrases.
- When you write Chimini for the user, use the community spelling (tr, ŕ, ñ, dh) unless the input uses Kisseberth's.

Nouns come in singular/plural classes, as in Swahili:
- m-/mw- → wa- for people: muntru/waantru 'person/people', mwaana/waana 'child/children', muke/wake 'woman/women'.
- chi- → zi-: chintru/zintru 'thing/things', chibuku/zibuku 'book/books'.
- m- → mi- for many objects: mtuumbi/mituumbi 'canoe/canoes'.
- i- (or ji-) → ma-: itiki/matiki 'watermelon/watermelons'.
- n-class nouns (nuumba 'house', mbuzi 'goat') do not change in the plural.
- Adjectives and possessives agree with the noun's class: mwaana msuura 'a nice child', waana wasuura 'nice children'; chibuku chaaka 'my book', zibuku zaaka 'my books'.
- The locative ending -ni means 'at/in': nuumba 'house' → nuumbaani 'at home, in the house'; muyi 'town' → muyiini 'in town'.

Linking words:
- "-a" of, agreeing with the possessed noun: ya (n-class, sg. inanimate), wa (people), cha (chi-class), za (plurals), la (class 11): luti la Ali 'Ali's stick', adadi ya wantu 'the number of people'.
- "na" and, with; "ka" with/by means of, to (a person's place); "karka" in, inside; "kama" like, than.
- Possessive roots: -aaka 'my', -ako 'your', -ake 'his/her', -iitu 'our', -awo 'their' (cha/ya/za + root: chaaka, yaake, zaawo); they also fuse onto nouns: mwaanawa 'my child', maanawe 'his/her child'.

Verbs: subject prefix + tense + (object) + stem + ending.
- Infinitive ku-/kh-: kuja 'to eat', khsuula 'to want', kuweeka 'to put'.
- Subject prefixes: ni-/n- I, u-/w- you, a-/ø he/she, chi- we, m- you (pl.), wa- they.
- Present progressive with na(ku)-: nakuja 'he is eating', nakhsuula 'I want / he wants'.
- Perfect with -ile/-iile/-eele (stem-dependent): oloshele 'he went', nuzile 'I bought'.
- Narrative past with chi-: chimwaambila 'and he told him'.
- Habitual with hu-: huuza 'he (usually) sells'.
- Object prefix before the stem: -m-/-mu- him/her (nimbishile 'I hit him'), -wa- them, -ku-/-khu- you, -n- me.
- Negation: "si" before infinitives and imperatives (si kumubla 'not to kill her'); negative subject prefixes nt-/ha-/si- on finite verbs (ntʰawana adabu 'they don't have manners', speendi 'I don't want').

Numbers: 1-5 are Bantu (musi, mbiŕi, ntratru, neh, ntaano), 6-9 are Arabic via Swahili (sita, saba, naane, kendra), tens are Arabic (ishirini 20, miya 100, alfu 1000). Numbers in between are "ten-and-one": ikumna mo 11.

Word order is Subject-Verb-Object like English; adjectives, possessives and demonstratives follow the noun (nuumba iyi 'this house', numbaa nkʰulu 'the big house').`;
