> An universitar / Academic year: **2026–2027**  
> Disciplina / Course: **Tehnologii Web / Web Technologies**  
> Statut / Status: **Draft v2.0 — pentru revizuire / for review**

---

# Rezervări și bilete la evenimente — RO

**Pachete obligatorii:** `CON` \+ `AUD`  
**Fișă comună:** [`00-general-specifications.md`](http://00-general-specifications.md)  
**Definiții pachete:** [`01-architectural-challenges.md`](http://01-architectural-challenges.md)

## 1\. Obiectiv

Organizatorii publică evenimente; utilizatorii rezervă temporar și confirmă locuri.

## 2\. Funcționalitate minimă

Evenimente, capacități, rezervări temporare, expirare, confirmare, anulare, bilete și administrare.

## 3\. Invariante și reguli critice

Un loc nu poate fi alocat simultan la două bilete valabile; expirarea și confirmarea nu pot produce o rezervare duplicată; schimbările critice sunt auditate.

## 4\. Scenariu de volum și sarcină

200 rezervări inițiate într-o sesiune demonstrativă; minimum 20 solicitări concurente la capacitate insuficientă; rezervările expiră după un interval configurabil de test.

## 5\. Verificări obligatorii ale pachetelor

CON: expirare versus confirmare și rezervări simultane; AUD: reconstrucția completă a unui bilet.

## 6\. Criterii comune de acceptare

- Un student din rolul obișnuit poate efectua fluxurile proprii, dar nu poate exercita operațiile rolului privilegiat.  
- Există teste automate pentru fluxurile critice, permisiuni, intrări invalide și invariante.  
- Cele două pachete sunt implementate, demonstrate și însoțite de rezultate reproductibile; simpla descriere nu este suficientă.  
- Raportul de coverage, testul comun de încărcare și estimarea capacității sunt predate, conform specificației generale.  
- Se livrează seed-uri sintetice, scripturi de test, ADR pentru fiecare pachet și instrucțiuni de demonstrație.

## 7\. Livrare pe etape

**M1:** cazuri de utilizare, actori, reguli, schemă, API, profil de sarcină, plan de teste și alternative pentru pachete.  
**M2:** API, persistență, reguli critice și testele inițiale; primul scenariu de pachet demonstrabil.  
**M3:** SPA integrată, testele complete, ambele pachete validate, rapoarte de acoperire și performanță, ADR și demonstrație.

## 8\. Extensie opțională

Locuri numerotate sau coduri QR validate local.

**Atenție:** extensia nu înlocuiește cerințele obligatorii și nu implică servicii plătite.

---

# Event Ticketing and Reservations — EN

**Mandatory packages:** `CON` \+ `AUD`  
**Common specification:** [`00-general-specifications.md`](http://00-general-specifications.md)  
**Package definitions:** [`01-architectural-challenges.md`](http://01-architectural-challenges.md)

## 1\. Objective

Organizers publish events; users temporarily hold and confirm seats.

## 2\. Minimum functionality

Events, capacities, temporary holds, expiration, confirmation, cancellation, tickets, and administration.

## 3\. Critical invariants and rules

A seat cannot be assigned to two valid tickets; expiration and confirmation cannot create duplicate allocations; critical changes are audited.

## 4\. Data and workload scenario

200 reservations in a demonstration session; at least 20 competing requests against insufficient capacity; holds expire after a configurable test interval.

## 5\. Mandatory package verification

CON: expiration versus confirmation and simultaneous holds; AUD: full ticket lifecycle reconstruction.

## 6\. Common acceptance criteria

- Ordinary users can complete their allowed workflows, but cannot perform privileged operations.  
- Automated tests cover critical workflows, permissions, invalid inputs, and invariants.  
- Both packages are implemented and backed by reproducible evidence; a description alone is insufficient.  
- Coverage report, common load test, and capacity estimate are delivered under the general specification.  
- Synthetic seed data, test scripts, an ADR per package, and demonstration instructions are provided.

## 7\. Milestone deliverables

**M1:** use cases, actors, rules, schema, API, workload profile, test plan, and package alternatives.  
**M2:** API, persistence, critical rules, and initial tests; first demonstrable package scenario.  
**M3:** integrated SPA, completed tests, both packages verified, coverage/performance reports, ADRs, and demonstration.

## 8\. Optional extension

Numbered seats or locally validated QR codes.

**Note:** extensions never replace mandatory requirements and must not require paid services.