# Karachi Karahi House – menu with table blocking

What's in this folder
- public/index.html – the customer menu (same as before, plus table blocking)
- public/staff/index.html – the staff screen, at yoursite.netlify.app/staff/
- netlify/functions/tables.mjs – the table service (stores which tables are busy)
- netlify.toml, package.json – settings Netlify reads

How it works
1. A customer types their table number. If that table already has an order in progress, they see a message and can't send an order.
2. When they tap "No, send my order", the table is marked busy.
3. Staff open /staff/, enter the PIN, and tap "Mark complete" when the order is done. The table is free again.
4. Safety net: a busy table frees itself after 120 minutes (change TTL_MINUTES in tables.mjs).
5. Orders with no table number (takeaway) are never blocked.
6. If the table service is down, the menu still works and orders still go to WhatsApp – tables just aren't blocked.

Set up (Netlify needs to run this folder, so dragging a single file is not enough)

Option A – GitHub (no command line)
1. Create a free GitHub account and a new repository.
2. Upload everything in this folder to it, keeping the folders as they are.
3. In Netlify: Add new site > Import an existing project > GitHub > pick the repository. Leave the build settings as they are (netlify.toml sets them) and deploy.
4. In Netlify: Site configuration > Environment variables > add STAFF_PIN with a PIN of your choice.
5. Deploys > Trigger deploy > Deploy site (so the PIN takes effect).

Option B – Netlify CLI (needs Node.js on a computer)
1. npm install -g netlify-cli
2. In this folder: netlify login, then netlify init
3. netlify env:set STAFF_PIN yourpin
4. netlify deploy --prod

Test it
1. Open the site on two phones. On phone 1 order for table 5 and tap send.
2. On phone 2 type table 5: you should see the "already has an order in progress" message.
3. Open /staff/ on a third device, enter the PIN, tap Mark complete twice. Phone 2 can now use table 5.

Optional: phone notification when staff mark a table complete
1. Install the free ntfy app on the phone that should get the alerts (iPhone or Android).
2. In the app, tap + and subscribe to a topic name only you know, e.g. karachi-karahi-8f3k29xq (make it long and random: anyone who knows the name can read the alerts).
3. In Netlify > Site configuration > Environment variables, add NTFY_TOPIC with that same topic name, then redeploy.
4. Mark a table complete on the staff screen: the phone gets "Table 7 complete".

Changing the menu or prices later: edit the MENU list near the bottom of public/index.html (or ask Claude to do it) and redeploy.
