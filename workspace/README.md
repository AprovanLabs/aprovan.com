# Aprovan Workspace landing page

The public page for Aprovan Workspace at https://aprovan.com/workspace/, with a waitlist. It is plain HTML, CSS, and JavaScript with no dependencies. It shares the main site's bucket and CloudFront distribution and loads nothing from the homepage app.

## Settings

Edit `config.json`, then publish again.

| Setting | Effect |
| --- | --- |
| `selfHostUrl` | Link for the self-hosting section. While empty, the section says it is coming soon and points to the waitlist. |
| `video` | File name of a video in `site/media/`, such as `demo.mp4`. While empty, the section is hidden. |
| `contact` | Address for contact and removal requests. |
| `site` | Public address of the page. |

Copy lives in `site/index.html`. Replace a screenshot with `./import-media.sh <name> <image>`.

The chat bar in the Agents section is a local preview that sends nothing. Its agents are the options in `#bot-menu`, with icons in `site/bots/`. Grok Bot is the only provider the page names.

## Work on it

Needs Node 22.12 or later.

```bash
cd workspace
node preview.mjs    # http://localhost:4400/workspace/, signups kept in memory
SELF_HOST_URL=https://example.com node preview.mjs
node --test
```

## Deploy

Needs the AWS CLI, `jq`, `zip`, `curl`, and `openssl`. Both commands are dry runs without `--yes`.

```bash
export AWS_PROFILE=aprovan
workspace/waitlist/waitlist.sh deploy --yes   # once, and after changes in waitlist/
scripts/deploy-workspace.sh --yes             # after any change to the page
```

`deploy-web.sh` leaves the `workspace/` prefix alone, and this deploy leaves `workspace/sw.js` in place to retire the old app's service worker.

## Read signups

Signups are in the DynamoDB table `aprovan-prd-use2-waitlist` in `us-east-2`, under keys starting with `signup#`. Each holds an email address and the time it was added.

```bash
workspace/waitlist/waitlist.sh list > signups.csv
workspace/waitlist/waitlist.sh count
workspace/waitlist/waitlist.sh remove someone@example.com
```

You can also browse the table in the DynamoDB console. Keep exported files out of this repository.

## How the waitlist works

The stack `aprovan-prd-use2-waitlist` holds the table and one Lambda function with a public URL. The function can add signups and can't read, list, or delete them. Only people with access to the AWS account can read the list. The page has no analytics or cookies, and logs hold no addresses.

- Each signup needs a single-use proof-of-work challenge that expires after ten minutes. The browser solves it in the background in well under a second.
- One network address (an IPv6 /64 counts as one) gets 10 attempts an hour, and everyone together gets 5,000 a day. Change these in `LIMITS` in `waitlist/handler.cjs`. Rate limits store a keyed hash that expires.
- A hidden field catches simple bots. Repeats get the same answer as new signups, so nobody can check whether an address is listed.
- The waitlist sends no email, so it can't be used to spam anyone. Addresses are unverified.

## Cost

Nothing at rest. Lambda stays inside its free allowance, and 10,000 signups cost about three cents in DynamoDB writes. The page is about 1 MB and fits CloudFront's free allowance. Five concurrent function instances and a cap of 50 writes a second bound the cost of a flood.

## Remove it

Delete `workspace/index.html` and `workspace/assets/` from the web bucket. Deleting the stack keeps the table, which also has deletion protection.
