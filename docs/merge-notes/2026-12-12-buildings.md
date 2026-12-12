# Merge notes: buildings from the client's sketch (2026-12-12)

The client sent a sketch of a building (shops on the ground floor, Floors 1–7 of
homes named A1–A5, B1–B5 …, with mixed types and balconies). We checked it against
the platform (document "Your building on Custodian Homes", 2026-12-11) and the
project lead approved fixing every gap and problem found, plus kitchens and Find
a Home filters.

## Client answers (2026-12-12)

- Ground floor + 7 floors of homes. Shops are named S1–S4. No duplexes, nothing below ground.
- Every floor: 1 and 2 are 2 bedroom without a balcony, 3 is 1 bedroom, 4 and 5 are
  2 bedroom with a balcony.
- Kitchen: its own choice for each home (Open / Closed / not said).
- Find a Home filters: type of home, kitchen, balcony.
- Single rooms, bedsitters and studios can share a floor with other homes. A single room
  shares the bathroom and toilet: two ticks per home ("Shared bathroom", "Shared toilet"),
  on by default for a new single room and changeable on any home. No shared kitchen
  tick, and no Find a Home filter for it.
- Bathrooms (later on 2026-12-12): not every home is self-contained. A home has common
  bathrooms and en-suite bedrooms (a bedroom with a bathroom inside; 1 = the master
  en-suite), set per home. New homes from 1 bedroom up start with 1 bathroom and no
  en-suite; the owner adds en-suites. The "En-suite" switch is replaced by the count.
  New feature: Bathtub. No new filter.
- Servant quarters are mostly in own-compound homes: houses keep the DSQ choice; on a
  building's floors it opens with "Add servant quarter (DSQ)" (or shows when set).

## What changed

- **Naming.** New block numbering "Floor letter + number": Floor 1 is A (A1, A2…),
  Floor 2 is B. Other levels can't clash with a floor letter: GF1, LG1, UG1, MZ1,
  PH1, RT1, B1-1. Every floor may have its own code (`unitCode`, "S" → S1, SA, S01),
  set when the building is created. Duplexes follow: A1-B1. (`lib/unit-naming`)
- **Levels.** Lower ground (-0.5) and upper ground (0.25) are real levels next to
  the mezzanine (0.5), with their own names (LGA / UGA, LG01 / UG01). (`lib/building`,
  `lib/floor-names`)
- **Each home on a floor.** A floor holds a plan per position (`unitPlans`: type,
  features, kitchen). New units take their position's plan; a vacant unit follows
  when the plan changes; occupied units never change. "Add floor above" copies the
  floor below; "Copy this layout to the floors above" repeats it. (`lib/floor-units`)
- **Bathrooms.** `Unit.baths` stays the total; `Unit.ensuites` (0–20, never more than
  bedrooms or bathrooms; the unit route refuses it with 400) is the part that is
  en-suite. Plans carry `baths` (common) and `ensuites`; `floorUnitDetails` adds them.
  `UNIT_LAYOUT_DEFAULTS`: 2–5+ bedroom start with 1 bathroom (was 2/2/3/4). Words:
  `ensuiteLabel`, `commonBaths` (`lib/building`). The property page now also loads
  each home's kitchen (it was missing from the select).
- **Home details.** `Unit.features` (balcony, terrace, garden, parking
  space, furnished, bathtub, shared bathroom, shared toilet; "ensuite" was removed, no
  saved home used it; a single room starts with the two
  shared ticks, `SHARED_ROOM_FEATURES`, unless its own plan says what it has), `Unit.kitchen` (open/closed/null), `Unit.photos` (up to 8, upload
  host only). Shown on the property page and Find a Home; editable on the unit form.
- **Home photos are checked.** They are part of the listing's photos in the
  automatic check (`checkAndPublish` adds them; past the 50-photo fingerprint limit
  they count as unreadable, so a person reviews). Changing them on a home that is
  live (or waiting for review) checks the property again (`unitPhotosChanged`).
- **Rent by type** (`Property.layoutRents`). Order: unit → floor → block → type →
  property price, in `effectiveRent` and `resolveUnitRent` alike.
- **Find a Home filters:** `layout`, `kitchen`, `balcony=1` on `/api/v1/units/vacant`
  (only known values reach the query).

## Fixed problems

- **Rent (money, approved 2026-12-12):** a new lease (tenant assignment, approved
  move-in request) took `unit.rent ?? property.price` and ignored floor and block
  rent. It now uses `unitRentAt` (the same chain as invoices and Find a Home). Also
  fixed on the property page, Units page, Favourites and Saved on this device.
  Existing leases are not changed.
- **Whole-block duplex** no longer overlaps (1A-2A, 3A-4A, never 2A-3A): the block
  switch fills in only where a duplex fits — not on a floor reached from below, not
  into a floor of another use, not across a missing floor. A floor's or unit's own
  duplex into another use or across a gap is refused (`structureProblems`). Existing
  buildings with the block switch on: vacant units follow on the next structure save;
  an occupied unit that would change gives the usual "move the tenant out first".
- **Shops into homes:** refused (floors without a use take the property's).
- **Top floor marked duplex:** creating it is refused, as editing already was.
- **Missing floor:** a warning in the editor (some buildings skip one on purpose).
  Lower/upper ground or a mezzanine with no ground floor: a warning too.

## Property types decide the tools (client answers 2026-12-12)

The client asked for more types, and for each type to open the right tools, "preset, can
switch". Their answers:

- **15 types**, grouped in the type list:
  - **Homes in a building** (floors builder): Apartment (floor letters A1, B1), Single rooms
    (floors start as Single room), Bedsitters (floors start as Bedsitter; kept apart from single
    rooms so neither name misleads, client 2026-12-12; a building with both sets each floor), Serviced apartments ("Every home
    furnished" switch, on by default), Hostel (2 beds per room).
  - **Own-compound house** (one-house setup): Bungalow (1 storey), Maisonette (2), Villa
    (2), Townhouse (3), Mansion (a new house style, 2 storeys, up to 3).
  - **Estate or compound** (houses generator): Gated estate / community, Compound houses.
  - **Commercial & mixed** (floors builder): Commercial building (Shops), Office block
    (Offices), Mixed-use building (ground floor Shops, Floor 1 Homes).
- **One house** is one unit named **"Main house"** (its separate DSQ "Main house-DSQ"),
  with style, storeys, bedrooms, common bathrooms, en-suites, kitchen, features, DSQ and
  size. The owner can open the full editor (more houses or floors) or set up units later.
  The house's bedrooms, bathrooms and size fill in the property's own fields.
- **Every type can still add blocks of floors or houses**; each block can switch kind.
- **The system admin picks each type's setup** (Property types page), also for types
  they add.
- **Developers** use the same types; a mixed estate is floors blocks plus houses blocks.
- **Existing properties are not changed.** Apartment, Villa and Bungalow keep their keys
  and labels.

Technical:

- `PropertyType.setup` (null = the built-in's own, else floors; `propertyTypeSetup`).
  Built-ins (`SEED_PROPERTY_TYPES`) are added once per process when missing: an
  insert-only upsert keyed on `key` (`ensureSeeded`), which also matches deleted records,
  so a built-in the admin renamed, switched off or deleted stays that way.
- Presets live in `lib/property-type-presets` (`typePreset`, `presetBlock`,
  `mainHouseBlock`, `furnishEveryHome`). They only fill in the form and new blocks; units,
  rent and saving work exactly as before (one-house = a houses block of 1 with a custom
  name). On a new property, another type replaces only blocks the type itself made and
  the owner has not changed.
- Inside a dashboard the account menu no longer shows Dashboard: the menu's Overview opens
  the same page (client 2026-12-12). Public pages keep it.

## Bulk generate follows the types (2026-12-12)

The owner asked for Bulk generate to be brought up to date with the changes above. It now:

- **Starts from the property's type** (`bulkStartSpec` in `lib/property-type-presets`):
  Single rooms, Bedsitters, Hostel (2 beds per room) and the others start their floors with
  the type's layout; Commercial and Office block start with Shops / Offices; Mixed-use starts
  with ground-floor Shops and homes above; own-compound and estate types start with a houses
  block in the type's house style and storeys. Everything stays changeable before generating.
- **Gives every home in a group its details** (`HomeDetails`, `detailPlans` in
  `lib/building-generator`): common bathrooms, en-suite bedrooms, kitchen and features. They
  go into the floor's plan (`unitPlans`), so units, structure edits and the preview make the
  same homes. Each home can still be changed later in the floor's plan. Hostel floors take
  no home details. A single room with chosen features keeps "Shared bathroom" and
  "Shared toilet" as well.
- **Serviced apartments**: Bulk generate starts with every home Furnished, also when used
  later in Manage structure (a plain "Add block" floor has no homes yet to furnish).
- **DSQ** on floors of homes is behind an "Add servant quarter (DSQ)" button (it is mostly
  for houses); houses still show it directly.
- **Manage structure** uses the property's type for "Add block" and Bulk generate as well
  (`PropertyStructureView` passes the preset).

No rule about units, rent or saving changed: this only fills in the form.
