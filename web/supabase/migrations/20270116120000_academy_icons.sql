-- Academies can choose from a larger icon set: widen the icon check to the ids in
-- src/modules/academies/validation.ts (ACADEMY_ICON_IDS). Existing values stay valid.
alter table public.academies drop constraint academies_icon_valid;
alter table public.academies
  add constraint academies_icon_valid check (
    icon in ('school', 'book', 'graduate', 'science', 'code', 'art', 'music', 'trophy', 'world', 'calculator', 'math', 'pi', 'ruler', 'shapes', 'atom', 'magnet', 'telescope', 'flask', 'test-tube', 'dna', 'leaf', 'plant', 'brain', 'earth', 'stethoscope', 'hospital', 'medicine', 'language', 'translate', 'quran', 'mosque', 'quill', 'notebook', 'book-open', 'library', 'pencil', 'teacher', 'student', 'mortarboard', 'backpack', 'abacus', 'certificate', 'presentation', 'idea', 'laptop', 'computer', 'source-code', 'robot', 'ai', 'database', 'game', 'rocket', 'briefcase', 'analytics', 'coins', 'handshake', 'justice', 'building', 'paint-brush', 'paint-board', 'drawing', 'camera', 'video', 'music-note', 'guitar', 'mic', 'theater', 'chef', 'football', 'basketball', 'tennis', 'swimming', 'running', 'dumbbell', 'yoga', 'chess', 'puzzle', 'medal', 'award', 'target', 'star', 'heart', 'baby', 'sun', 'moon', 'tree', 'compass', 'airplane', 'car', 'hourglass', 'calendar')
  );
