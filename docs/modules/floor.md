# Floor plan

Areas, tables, waiter sections and QR cards (`modules/floor`, screens `/floor`, `/waiter-sections`).

## The room

- Each area is one room or floor: size, walls, windows, doors, bar, stage, pool, stairs, toilets, plants, and a drawing or photo laid underneath to trace (private, guests never see it). It is data on `floor.area.room`; `widgets/floor-plan` is the only component that draws it (`element-shape.tsx` holds the look of each thing).
- The plan is a picture of a real room: never mirrored in Arabic.
- Move, turn, resize by mouse, finger or keyboard (arrows move, Shift and arrows resize, R turns, Delete removes, Ctrl/Command with D copies, Z undo, Y redo). Snaps to 10 cm and 15 degrees.
- A room is saved whole, with a version. A save made from an older copy is refused (`room_changed`).
- Undo covers moving, sizing and turning, things put in or taken out, starting shapes and copies. Removing a table is confirmed first and cannot be undone: its QR code ends.
- Starting shapes by venue type are plain data (`features/floor/templates.ts`). They draw the room, not the tables.
- A table can be marked step-free, with a view, by the bar, or booked by phone only. The booking page filters by these.

## Pictures

- Several per venue, area and table, sorted, with words in both languages; one can be marked "the view from this table". A photo with recognisable people is refused without their consent.
- Made pictures of a room come only from an image model behind `RoomPictureMaker` (`setRoomPictureMaker`). It gets the venue's photos and the layout in words. The result is private until approved and marked as an illustration everywhere. **No service is connected**: when one is, it asks `platform/ai` (`grantFor(ctx, 'fal')`, `recordUse`) and must be called outside the request's transaction.

## Open

- A combination of tables cannot be drawn as one.

## What a guest is told before choosing a table

Per area, the owner can say when the sun is on it (outdoor areas, one stretch of the day) and how loud it is (quiet, lively, loud). The booking page shows sun or shade at the hour asked for, the noise, and for a table in a room with a stage on the plan, the distance to it in metres (worked out from the layout). Nothing is shown where nobody said. The sun is the venue's own statement, not worked out from the sun's position, and one stretch a day for the whole year.
