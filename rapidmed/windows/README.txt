RapidMed prototype for Windows (CSE4203 Milestone 3)
====================================================

RapidMed helps ambulance crews choose a hospital, hold a bed there and send the
patient's vital signs ahead, even without a network. This folder runs the whole
prototype on one Windows PC, with no Docker and nothing to install. All patient
data in it is made up.

Start
-----
1. Unzip the whole folder, for example to your Desktop. Do not start
   RapidMed.exe from inside the zip file.
2. Double-click RapidMed.exe. A black window opens: keep it open while you use
   RapidMed. If Windows says "Windows protected your PC", click "More info" and
   then "Run anyway" (the program has no publisher signature). To avoid that
   message, right-click the zip file before unzipping it, choose Properties and
   tick "Unblock".
3. The first time, it asks for a Google Maps key. This is optional:
   - paste a key that may use Google's Routes API, to get real driving times
     with live traffic, or
   - just press Enter to use the built-in fake maps.
   The key is checked with Google and kept on this PC only, for your Windows
   user, in %LOCALAPPDATA%\RapidMed\rapidmed.env. It is never written into this
   folder, so you can pass the folder on without your key.
4. About 30 seconds later (the first start sets up the database) your browser
   opens two tabs:
     Paramedic app    http://localhost:8080   paramedic1, paramedic2 or paramedic3
     Hospital portal  http://localhost:8081   coordinator1 to coordinator4, or supervisor1
   The password of every demo account is: rapidmed-demo

Stop
----
Press Ctrl+C in the RapidMed window, or close the window. Your cases are kept
for the next start.

Good to know
------------
- Needs Windows 10 or 11, 64-bit, and about 300 MB of disk space.
- Data, keys and logs are in %LOCALAPPDATA%\RapidMed (type that into the
  Explorer address bar). Delete that folder to start again with an empty
  database.
- To change or remove the Google key, open a command prompt in this folder and
  run:  RapidMed.exe --change-key
- If the window says the key's Google quota is used up, RapidMed still works:
  travel times are marked "estimate" until Google resets the quota (daily
  quotas reset at midnight Pacific time). A ranking asks Google for one route
  per nearby hospital (up to 8), so a cap such as 100 route requests a day
  runs out quickly; raise it under "Quotas" for the Routes API in the Google
  Cloud console.
- RapidMed uses the ports 8080, 8081, 3000, 4001, 4002 and 55432, on this PC
  only: nothing is opened to the network. If one is taken (for example by
  "docker compose up" of the same project), stop that program, or copy
  rapidmed.env.example to rapidmed.env and choose other ports there.
- If the window says PostgreSQL needs the Microsoft Visual C++ Redistributable,
  install it from https://aka.ms/vs/17/release/vc_redist.x64.exe and start
  RapidMed.exe again.
- If a part does not start, the window names its log file, in
  %LOCALAPPDATA%\RapidMed\logs.

What runs inside
----------------
RapidMed.exe is Node.js with the RapidMed launcher inside. It starts, each on
127.0.0.1 only:
  pgsql\           PostgreSQL 17, the database (port 55432)
  app\engine\      the RapidMed engine (port 3000)
  app\fake-sanad\  a stand-in for Sanad, the health record service (port 4002)
  app\fake-maps\   a stand-in for Google's Routes API, only without a key (4001)
  app\web\         the paramedic app (8080) and the hospital portal (8081)
The source code is in https://github.com/Mars1627/Sanad, folder rapidmed.
