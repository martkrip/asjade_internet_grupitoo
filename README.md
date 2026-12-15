# Githubi link:
https://github.com/martkrip/asjade_internet_grupitoo

# Meeskonnaliikmed:
Martin Toomas Kripsaar
Sten Reins
Alina Rohozinska

# Installation

## Arduino file
1. Klooni repositooriumi
2. Installeeri Arduino IDE
3. Ava liiklus.ino faili
4. Laadige üles (upload) Arduino faili teie Arduino peale.

Teie arduino peaks nüüd jälgima liiklusesätteid liiklus.html failis

## Liiklus
1. Ava liiklus.html veebibrauseril
2. Muuta liiklussätteid veebilehel

## Arduino ehitamine
Jälgi elektriskeemi ja ühenda komponendid Arduinole

# Elektriskeem
<img width="2560" height="1231" alt="grupitoo_asjade_internet" src="https://github.com/user-attachments/assets/b0ca7f0f-e2d9-4b2e-83e1-88f714cd4749" />

# GOOGLE DOKUMENT
https://docs.google.com/document/d/1NKxyO26GTM1qUAEkGO6HxNEeYm2Cqc-4FIC2GyzKEzA/edit?usp=sharing

# RISTMIK
Paldiski mnt x Endla x Mustamäe tee ristmik
https://www.google.com/maps/@59.4291928,24.7047761,10a,75y,51.43h,84.14t/data=!3m7!1e1!3m5!1sVwSRsLq5RVtYY5KHegDGXA!2e0!6shttps:%2F%2Fstreetviewpixels-pa.clients6.google.com%2Fv1%2Fthumbnail%3Fcb_client%3Dmaps_sv.tactile%26w%3D900%26h%3D600%26pitch%3D5.859999999999999%26panoid%3DVwSRsLq5RVtYY5KHegDGXA%26yaw%3D51.43!7i16384!8i8192?entry=ttu&g_ep=EgoyMDI2MTExMC4wIKXMDSoASAFQAw%3D%3D

# Video
https://drive.google.com/file/d/1lEW_2kmW4G6jGMpwO3naweZ2ETjz3JAM/view

# LIIKLEJAD
| Foor | Kust → kuhu |
|---|---|
| **A1** | Mustamäe tee → Paldiski mnt (kirdesse), otse |
| **A7** | Paldiski mnt (kirdest) → Mustamäe tee, otse |
| **A3** | Paldiski mnt (läänest) → Endla, otse |
| **A6** | Endla → Paldiski mnt (läände), otse |
| **A4** | Paldiski mnt (läänest) → Paldiski mnt (kirdesse), vasakpööre |
| **A5** | Endla → Mustamäe tee, vasakpööre |
| **J1** | jalakäijad üle parempöörde Mustamäe tee → Endla |
| **J3** | jalakäijad üle Paldiski mnt läände mineva sõidutee |
| **J4** | jalakäijad üle Endla vasakpöörde radade |
| **J5** | jalakäijad üle Endla läände mineva sõidutee |
| **J6** | jalakäijad üle Mustamäe tee |

Fooride kohad on meeskonna joonise järgi (Google Doc → „Valgusfooride kaart“, A2 ei ole).

# FOORITSÜKKEL
Kolm faasi, mis korduvad:

| Faas | Autod | Jalakäijad |
|---|---|---|
| 1 | **A1 + A7** otse | J4, J5 |
| 2 | **A3 + A6** otse | J1, J4, J6 |
| 3 | **A4 + A5** vasakule | J1, J3, J5 |

Miks nii:
- **Vasakpööre lõikab vastassuuna otsesõitu.** A4 (läänest kirdesse) sõidaks A6-le ette ja A5 (Endlalt Mustamäele) A3-le ette. Seepärast ei saa A3–A6 kõik korraga sõita: vasakpööretel on oma faas.
- **A4 ja A5 sõidavad korraga**, sest nende teed ei ristu: A4 läheb ristmikul A5-st põhja poolt mööda (ristmik on just nii ehitatud).
- **A1 ja A7** on vastassuunad eraldi sõiduteedel, nemad ei ristu.
- **Vasakpöörded on pärast otsesõitu.** Nii saab J6 (25 m pikk ülekäik üle Mustamäe tee) 4 s rohkem rohelist kui vastupidise järjekorraga.
- **Jalakäija saab rohelise igas faasis, kus ükski tema rada ületav auto ei sõida** (`main.js` arvutab selle ise). J1, J4 ja J5 saavad nii rohelise kahes faasis järjest.

Kes kellega ristub (✗ = ei tohi korraga sõita, ✓ = võib):

| | A1 | A7 | A3 | A6 | A4 | A5 |
|---|---|---|---|---|---|---|
| **A1** | – | ✓ | ✗ | ✗ | ✗ | ✗ |
| **A7** | ✓ | – | ✗ | ✗ | ✗ | ✗ |
| **A3** | ✗ | ✗ | – | ✓ | ✓ | ✗ |
| **A6** | ✗ | ✗ | ✓ | – | ✗ | ✓ |
| **A4** | ✗ | ✗ | ✓ | ✗ | – | ✓ |
| **A5** | ✗ | ✗ | ✗ | ✓ | ✓ | – |

Jalakäijad: J1 ✗ A1 · J3 ✗ A6, A7 · J4 ✗ A5 · J5 ✗ A6 · J6 ✗ A1, A5, A7.
(J1 rada ületab parempöörde Mustamäe tee → Endla, mis sõidab koos A1-ga; J3 rada ületab parempöörde Paldiski mnt kirdest → läände, mis sõidab koos A7-ga.)

## Vaheajad
Vaheaeg on aeg ühe foori rohelise lõpust temaga ristuva foori rohelise alguseni. Selle ajaga jõuavad viimased autod (või jalakäijad) konfliktikohast mööda.

- Auto: roheline → **vilkuv roheline 3 s** → **kollane 3 s** → punane … **punane + kollane 2 s** → roheline
- Jalakäija: roheline → **vilkuv roheline 3 s** → punane

Iga ristuva paari vaheaeg (`main.js` → `INTERGREEN`) on arvutatud RiLSA (Saksa fooride juhend) valemiga ristmiku päris mõõtudest (OpenStreetMap):
`t = 3 s + (s_r + 6 m) / v_r − s_e / 11,1 m/s`, jalakäijal `t = raja pikkus / 1,2 m/s − s_e / 11,1 m/s`.
(`s_r` = lahkuja stoppjoonest konfliktikohani, `s_e` = tulija stoppjoonest konfliktikohani, `v_r` = 10 m/s otse, 7 m/s pöörded.)

Näide: A4 → A6 vaheaeg on **11 s**, sest A4 vasakpööre sõidab konfliktikohani 57 m, A6 aga ainult 23 m. Seepärast ei saa A6 kohe pärast A4 rohelist minna.
Faaside vahel tulevad nii vaheajad 9,5 s (1 → 2), 6 s (2 → 3) ja 8,5 s (3 → 1). Jalakäija J6 roheline lõpeb varem kui autodel, et ta jõuaks 25 m raja enne A5 rohelist läbi käia.

## Ohutus
- Enne kasutamist kontrollib leht plaani (`verifyPlan`): ristuvad foorid ei ole kunagi korraga lubatud ja iga vaheaeg on täis.
- Töö ajal kontrollib leht iga 100 ms (`checkConflicts`), nagu päris fooride kontroller. Kui kaks ristuvat foori saaksid korraga liikumisloa, lähevad kõik foorid **vilkuvale kollasele**.
- Lehe avamisel ja pärast öörežiimi: autodele kollane 3 s → kõik punased 6 s → punane+kollane → faas 2 (sellest faasist saab kõige kiiremini ohutult alustada).
- Jalakäija nupp lõpetab praeguse faasi varem, aga ainult siis, kui kõik rohelised on saanud vähemalt 5 s. Vilkumised, kollased ja vaheajad jäävad samaks.

Leht näitab kaardi all **fooriplaani**: iga foori rida ühe tsükli jooksul ja must joon praeguse hetke kohal.

## Eeldused ja edasi
- Parempöörded Paldiski mnt (läänest) → Mustamäe tee ja Endla → Paldiski mnt (kirdesse) on eraldi teel, ilma foorita (sebra), mudelis neid pole.
- J6 on üks foor üle kogu Mustamäe tee (25 m), seetõttu on tema roheline lühike (~6 s). Päris ristmikul on keskel saar ja kaks eraldi foori; mudelis võiks J6 jagada kaheks.
- Doc-i joonisel on Paldiski mnt lääneharu ülekäigul (üle A3 ja A4 radade) ka märge J2, koodis seda pole. Selle saaks lisada faasi 1 (siis on A3 ja A4 punased).

# REŽIIMID
Leht valib režiimi kella järgi (rippmenüüst saab ka käsitsi valida). Tabelis on püsiva rohelise pikkus (vilkumine, kollane ja vaheajad tulevad juurde):

| Režiim | Kellaaeg | A1, A7 | A3, A6 | A4, A5 | Tsükkel |
|---|---|---|---|---|---|
| Hommik | 06–10 | 25 s | 15 s | 12 s | 85 s |
| Päev | 10–16 | 15 s | 15 s | 10 s | 73 s |
| Õhtu | 16–23 | 20 s | 15 s | 15 s | 83 s |
| Öö | 23–06 | vilkuv kollane | vilkuv kollane | vilkuv kollane | jalakäijad väljas |

A1/A7 rohelist saab lehel muuta (nupp „Muuda“); muudatus ja režiimi vahetus kehtivad järgmise tsükli algusest.
Demo või video jaoks saab kella simuleerida: `liiklus.html?kell=08:30` (kell jookseb sealt edasi, nt `?kell=09:59` näitab minuti pärast üleminekut päevarežiimile).

# ANDMETE LIIKUMISE SKEEM
Vt [andmete_liikumise_skeem.md](andmete_liikumise_skeem.md): millised üksused on, mis andmed ja millal nende vahel liiguvad, paketi näited.

# SUUNANOOLED
Kaardil näitavad nooled, kuhu iga foori liiklejad lähevad. Roheline nool = võib minna, kollane, punane = peab ootama, katkendjoon = jalakäijad.
Autode nooled on päris sõiduradade järgi (OpenStreetMap, sobitatud kaardipildile); jalakäijate rajad on päris ülekäikude kohal meeskonna joonise järgi.
Noolte koordinaadid on `liiklus.html` failis `<svg class="routes">` all (pildi järgi x 0–1000, y 0–600).
