-- No picture of a dish is drawn by code any more. Dishes that showed a library drawing show their name alone.
-- The old files stay where they are: only the menu stops pointing at them.
update catalog.item set image_file_id = null
 where image_file_id in (select id from platform.file where origin = 'library_illustration');

delete from library.picture_file where picture_key like 'drawing-%';
