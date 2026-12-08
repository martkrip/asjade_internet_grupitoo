# Andmete liikumise skeem

## Üldkirjeldus

Süsteemis on kaks liiki **iseseisvalt toimivaid üksusi**:

| Üksus | Mis see on | Mida teeb |
|---|---|---|
| **Juhtleht** (`liiklus.html` + `main.js`) | Veebileht arvuti brauseris | Arvutab fooride faasid (režiim kella järgi), näitab ekraanil fooride olekut ja suunanooli, saadab oleku füüsilistele fooridele |
| **Füüsiline foor** (ESP8266 + `arduino/liiklus.ino`) | Väike veebiserver samas WiFi-s, iga plaat = üks autofoor + üks jalakäijate foor | Võtab olekut vastu, paneb LED-id põlema. Kui 5 s jooksul olekut ei tule, läheb ise turvarežiimi (autodele vilkuv kollane) |

Juhtleht on **ainus**, kes otsustab, mis tuli põleb. Foorid ei räägi omavahel ega saada midagi lehele tagasi peale vastuse „OK“. Vahendajat (Apps Script, pilveserver) ei ole: leht saadab andmed otse foorile kohalikus WiFi võrgus.

```mermaid
flowchart LR
    U([Kasutaja]) -- "nupud: režiim, rohelise aeg,<br/>jalakäija nupp" --> L
    C([Arvuti kell]) -- "kellaaeg → režiim" --> L
    L["Juhtleht<br/>liiklus.html + main.js<br/>(brauser)"] -- "HTTP GET /state?...<br/>oleku muutusel + iga 2 s" --> E1["ESP8266<br/>valgusfoor-a1.local<br/>A1 + J1"]
    L -- "HTTP GET /state?..." --> E2["ESP8266<br/>valgusfoor-a7.local<br/>A7 + J6"]
    E1 -- "200 OK" --> L
    E2 -- "200 OK" --> L
    E1 -- "D0–D4" --> LED1(["LED-id"])
    E2 -- "D0–D4" --> LED2(["LED-id"])
    L -- "ekraanil foorid<br/>ja suunanooled" --> S([Ekraan])
```

## Millal andmed liiguvad

1. **Oleku muutus** (nt „Faas 1: A1 ja A7 sõidavad otse“ → „Faas 1: roheline lõpeb“, või jalakäija roheline lõpeb varem kui autodel): leht saadab uue oleku kohe.
2. **Heartbeat ehk elumärk**: kui olek ei muutu, saadab leht sama oleku iga **2 s** järel uuesti. Nii teab foor, et leht töötab.
3. **Kasutaja vajutab nuppu** (režiim, jalakäija nupp): kui olek muutub, saadetakse see kohe (punkt 1). Režiimi ja rohelise aja muutus kehtib järgmise tsükli algusest.
4. **Režiimi vahetus kella järgi** (nt kell 10:00 hommik → päev, kell 23:00 öö): olek muutub ja saadetakse kohe.
5. **Leht kinni või WiFi maas**: andmeid ei tule. Foor ootab **5 s**, seejärel lülitub ise vilkuvale kollasele, kuni olekud jälle tulevad.

Kui eelmine päring samale foorile veel käib, uut ei saadeta (järgmine heartbeat saadab uuesti). Päringu aegumine on 1,5 s.

```mermaid
sequenceDiagram
    participant L as Juhtleht (brauser)
    participant E as ESP8266 (A1 + J1)
    Note over L: Faas 1: A1 ja A7 sõidavad otse
    L->>E: GET /state?A1=green&...&J1=red&...
    E-->>L: 200 OK
    Note over E: A1 roheline, J1 punane
    L->>E: (2 s pärast) sama olek uuesti – heartbeat
    E-->>L: 200 OK
    Note over L: Faas 1: roheline lõpeb
    L->>E: GET /state?A1=blinkinggreen&...&J1=red&...
    E-->>L: 200 OK
    Note over L: Leht suletakse
    Note over E: 5 s ühtegi päringut → vilkuv kollane
```

## Paketi näited

Leht saadab alati **kõigi** fooride oleku. Iga ESP võtab sealt ainult enda signaalid (`CAR_SIGNAL`, `PERSON_SIGNAL`) ja ülejäänud jätab tähele panemata.

**1. Faas 1: A1 ja A7 sõidavad otse (päevane režiim)**
```http
GET /state?A1=green&A7=green&A3=red&A6=red&A4=red&A5=red&J1=red&J3=red&J4=green&J5=green&J6=red HTTP/1.1
Host: valgusfoor-a1.local
```
Vastus:
```http
HTTP/1.1 200 OK
Access-Control-Allow-Origin: *
Content-Type: text/plain

OK
```
ESP Serial Monitor: `A1: green, J1: red`

**2. Vaheaeg: A1 ja A7 peatuvad** (J4 jääb roheliseks, sest temaga ristub ainult A5)
```http
GET /state?A1=yellow&A7=yellow&A3=red&A6=red&A4=red&A5=red&J1=red&J3=red&J4=green&J5=red&J6=red HTTP/1.1
```

**3. Faas 2: A3 ja A6 sõidavad otse**
```http
GET /state?A1=red&A7=red&A3=green&A6=green&A4=red&A5=red&J1=green&J3=red&J4=green&J5=red&J6=green HTTP/1.1
```

**4. Faas 3: A4 ja A5 pööravad vasakule**
```http
GET /state?A1=red&A7=red&A3=red&A6=red&A4=green&A5=green&J1=green&J3=green&J4=red&J5=green&J6=red HTTP/1.1
```

**5. Öörežiim (kell 23–06) või ohutusviga**
```http
GET /state?A1=blinkingyellow&A7=blinkingyellow&A3=blinkingyellow&A6=blinkingyellow&A4=blinkingyellow&A5=blinkingyellow&J1=off&J3=off&J4=off&J5=off&J6=off HTTP/1.1
```

## Võimalikud väärtused

| Signaal | Väärtused |
|---|---|
| Autod (`A1`, `A3`–`A7`) | `green`, `blinkinggreen`, `yellow`, `red`, `redyellow`, `blinkingyellow` |
| Jalakäijad (`J1`, `J3`–`J6`) | `green`, `blinkinggreen`, `red`, `off` |

Vilkumist ei saadeta iga 0,5 s järel: leht saadab ainult sõna `blinkinggreen` või `blinkingyellow` ning ESP vilgutab LED-i ise.
