# Exercise reference catalogue — Fovyn V2

Primary provider: [Kinetic.place hosted REST API](https://github.com/kinetic-place/exercises-api), `GET https://api.kinetic.place/v1/exercises?q=...&limit=60`. Provider-maintained, no key required on the documented public tier (default unauthenticated quota 50 requests/day). Its README documents 908 exercise records, 17 muscle groups and 44 equipment types. Search is explicitly submitted rather than issuing queries per keypress; successful query results are bounded in-session and cached 15 minutes. Only public search terms are transmitted (no profile, session, gym IDs or credentials). Source references and licences are retained on selected records. The API documentation was inspected; live endpoint could not be reached in this development environment and requires hosted/mobile smoke testing.

Fallback: [Free Exercise DB](https://github.com/yuhonas/free-exercise-db), revision `f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5`, upstream `dist/exercises.json` blob `37beaac6031b34f7a7322b3150d201182c49a71b`, 876 unique source IDs. `public/reference/exercises-v2.json` is a compact metadata-only projection (ID, name, equipment, primary muscles, category), 115,172 bytes, loaded only on provider failure/no match. It is not copied into Supabase or the personal library. No third-party images, video files, or thumbnails are redistributed. Online instructions are displayed with source attribution; selected instruction snapshots are retained with source metadata. Media rights have not been independently verified.

Search shows movement-family suggestions where conservatively identifiable, requires explicit family selection or equipment-neutral creation, and never automatically imports. Unknown family classification must be confirmed. Imported exercises use existing training_exercises and training_gym_exercises tables; no database migration, external subscription, or paid API is required. Gym availability and preference are opt-in; workout substitutions remain restricted to the same movement family. Matching reference source IDs and exact equivalent variations in the same family are reused; archived variations must be restored instead of duplicated.

## Kinetic.place dataset licence

```
MIT License

Copyright (c) 2026 Kinetic.place

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## Free Exercise DB licence

```
This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>

```
