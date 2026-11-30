# Meeskonnaliikmed:
Martin Toomas Kripsaar
Sten Reins
Alina Rohozinska

# GOOGLE DOKUMENT
https://docs.google.com/document/d/1NKxyO26GTM1qUAEkGO6HxNEeYm2Cqc-4FIC2GyzKEzA/edit?usp=sharing

# RISTMIK
Kreutzwaldi tänav
https://www.google.com/maps/@59.4291928,24.7047761,10a,75y,51.43h,84.14t/data=!3m7!1e1!3m5!1sVwSRsLq5RVtYY5KHegDGXA!2e0!6shttps:%2F%2Fstreetviewpixels-pa.clients6.google.com%2Fv1%2Fthumbnail%3Fcb_client%3Dmaps_sv.tactile%26w%3D900%26h%3D600%26pitch%3D5.859999999999999%26panoid%3DVwSRsLq5RVtYY5KHegDGXA%26yaw%3D51.43!7i16384!8i8192?entry=ttu&g_ep=EgoyMDI2MTExMC4wIKXMDSoASAFQAw%3D%3D



# REŽIIMID
Leht valib režiimi kella järgi (rippmenüüst saab ka käsitsi valida):

| Režiim | Kellaaeg | Autode roheline | Jalakäijate roheline |
|---|---|---|---|
| Hommik | 06–10 | 25 s | 8 s |
| Päev | 10–16 | 15 s | 15 s |
| Õhtu | 16–23 | 20 s | 12 s |
| Öö | 23–06 | vilkuv kollane | väljas |

Demo või video jaoks saab kella simuleerida: `liiklus.html?kell=08:30` (kell jookseb sealt edasi, nt `?kell=09:59` näitab minuti pärast üleminekut päevarežiimile).

# ANDMETE LIIKUMISE SKEEM
Vt [andmete_liikumise_skeem.md](andmete_liikumise_skeem.md): millised üksused on, mis andmed ja millal nende vahel liiguvad, paketi näited.

# SUUNANOOLED
Kaardil näitavad nooled, kuhu iga foori liiklejad lähevad. Roheline nool = võib minna, punane = peab ootama, katkendjoon = jalakäijad.
Noolte koordinaadid on `liiklus.html` failis `<svg class="routes">` all (pildi järgi x 0–1000, y 0–600).
