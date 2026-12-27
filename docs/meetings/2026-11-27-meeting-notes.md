# Advisor meeting – 27 November 2026

**Type:** Advisor meeting  
**Date / time:** Friday 27 November 2026, 13:00 (about 24 minutes)  
**Place:** online  
**Attendees:** the advisor and team members  

> TODO (Ezgi): confirm which team members attended

**Notes by:**  

> TODO (Ezgi): who took the notes

**Related:** –  

## Agenda

> TODO (Ezgi): agenda of the meeting

## Discussion

This was the first GP1 advisor meeting. Summary of the advisor's points:

- At its core this is a GIS project: traffic, population, shops / malls, main-road access, transformers and competing stations are all geographic data, so the database and data layers must be designed for GIS, not as plain tables.
- Electricity (grid / transformer) data is critical; find out whether it can be obtained.
- The roles are not realistic yet: an "analyst" does not decide where a charging station is built. Who uses the system, who decides, and for which problem must be clear.
- The project must be tied to real life: interview real people or make a very strong own analysis, and solve a real problem, not an imagined one.
- The literature has 7 approaches; the team must justify which one it builds on and why. The jury at the end of the term will ask "why did you decide this way?".
- The map in the app is too small; GIS systems work on a large map.
- If no real data can be found, continuing with assumed data is acceptable, but real data must be used where it is accessible.
- Each country's data, city layout and electricity rules differ, so foreign literature cannot be applied to Turkey as it is. Research Turkey: is there a similar decision support system, which companies share data, what can be taken from Google Maps.
- Example of a possible target user: site / apartment managements (regulation, comparing offers from charging companies).

## Decisions

> TODO (Ezgi): decisions taken at the meeting

## Action items

### Contact real people and interview them

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 1 | Contact companies that build charging stations (e.g. Astor Enerji / Astor Şarj, Trugo, etc.) and institutions that may hold electricity data (electricity distribution companies, etc.) via LinkedIn or e-mail | Team | TODO | – |
| 2 | Ask for a short 30-minute meeting within the graduation project and get feedback on what should be in the decision support mechanism | Team | TODO | – |
| 3 | By next week (4 December 2026), bring feedback from these interviews | Team | 4 Dec 2026 | – |

### Clarify the target user and the problem solved

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 4 | Define for whom in real life (e.g. charging station building companies or site / apartment managements) this decision support system is made, which problem it solves, and who exactly the decision maker and analyst roles are | Team | TODO | – |
| 5 | Clarify which answers the system will give to the user | Team | TODO | – |

### Update the requirements document

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 6 | Add clear answers to the following questions to the document: (1) Who uses the system in real life? (2) Which data layers and which calculation methods are needed while using it? (3) Which data can you access for this project and which data can be taken from open sources? (4) Can you get the electricity layers from electricity companies? If there is no access (because this is a graduation project), state what is used instead, with the reason | Team | TODO | – |
| 7 | Justify which of the 7 approaches in the literature you take as the base and why | Team | TODO | – |

### Do data and web research

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 8 | Research open-source map / GIS data (consult AI on this too) | Team | TODO | – |
| 9 | Do Turkey-focused web research: is there a similar charging decision support system in Turkey, is there a company other than Trugo that shares data, is there data that can be taken from outside, from Google Maps | Team | TODO | – |
| 10 | Obtain the data of places that already have charging stations (AC/DC) | Team | TODO | – |
| 11 | If electricity data and other real data are accessible, access them; if no data comes out of anywhere, continue with hypothetical data | Team | TODO | – |

### Design a GIS-focused system and database

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 12 | Examine real decision support systems that include GIS, such as the Land Registry and Cadastre (Tapu Kadastro) map or the Trugo map | Team | TODO | – |
| 13 | Enlarge the map layer in the application and build the workflow around the map | Team | TODO | – |
| 14 | Instead of a standard table format, redesign the database design and data layers from scratch to fit a Geographic Information System (GIS) structure | Team | TODO | – |

### Share documents and links with the advisor

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 15 | Send the GitHub and Google Drive links to the advisor | Team | TODO | – |
| 16 | Add the technologies used (e.g. Python, .NET, Mapbox, OpenStreetMap) and the backend database type (relational, or suited to GIS) to the documentation | Team | TODO | – |
| 17 | Add the system architecture document you prepared to GitHub and also send it to the advisor as a PDF | Team | TODO | – |

> TODO (Ezgi): fill in the Due dates marked TODO and the issue numbers

## Next meeting

Friday 4 December 2026, 13:00. Expected: feedback from interviews and real data.
