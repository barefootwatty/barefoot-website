// Print the enquiry auto-reply exactly as it would be sent, without sending
// anything. A real test enquiry lands in GW's inbox, so use this instead.
//
// Run it inside the website folder with macOS's built-in JavaScript runner
// (there is no Node on GW's Mac):
//
//   JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
//   $JSC pipeline/tools/preview_autoreply.js -- . "Run-off page"
//   $JSC pipeline/tools/preview_autoreply.js -- . "Fly fishing page"
//   $JSC pipeline/tools/preview_autoreply.js -- . "Run-off page" waitlist
//   $JSC pipeline/tools/preview_autoreply.js -- . "Run-off page" noprices
//
//   1st  the website folder
//   2nd  which page's form the enquiry came from (the form's data-source):
//        "Homepage", "Run-off page", "Bynoe / Dundee page" or "Fly fishing page"
//   3rd  optional: "waitlist" = they tapped a booked or held date,
//        "noprices" = what goes out if the price file cannot be read
//
// It runs the WHOLE of api/enquiry.js, handler included. jsc has no network at
// all: fetch below is a stand-in that hands back the two local JSON files and
// catches the two emails instead of sending them.
//
// Keep text typed on the command line plain ASCII: jsc garbles anything else.

var site = arguments[0] || ".", source = arguments[1] || "Homepage", mode = arguments[2] || "";
var sent = [];
var process = { env: { RESEND_API_KEY: "not-a-real-key" } };
var console = { error: function () { print("[logged] " + Array.prototype.join.call(arguments, " ")); } };

function fetch(url, opts) {
  if (url === "https://api.resend.com/emails") {
    sent.push(JSON.parse(opts.body));
    return Promise.resolve({ ok: true, text: function () { return Promise.resolve(""); } });
  }
  // The live dates (the Barefoot calendar) can't be reached from here, so the
  // preview shows the saved copy in assets/availability.json, as the real
  // function does when the calendar can't be read.
  if (url === "https://preview.invalid/api/availability") return Promise.resolve({ ok: false, status: 404 });
  var m = /^https:\/\/preview\.invalid\/(assets\/[a-z]+\.json)$/.exec(url);
  if (!m) throw new Error("unexpected fetch: " + url);
  if (mode === "noprices" && m[1] === "assets/pricing.json") return Promise.resolve({ ok: false, status: 404 });
  var text = readFile(site + "/" + m[1]);
  return Promise.resolve({ ok: true, json: function () { return Promise.resolve(JSON.parse(text)); } });
}

var code = readFile(site + "/api/enquiry.js").replace("export default async function handler", "async function handler");
(0, eval)(code + "\nglobalThis.__handler = handler;");

var res = {
  setHeader: function () {},
  status: function (c) { this.code = c; return this; },
  json: function (j) { this.body = j; return this; },
};
var enquiry = {
  name: "Sam Example", email: "sam@example.com", phone: "0400 000 000", size: "4", days: "5", message: "",
  when: (mode === "waitlist" ? "Waitlist: " : "") + "(the dates they tapped)",
  source: source,
};

__handler({ method: "POST", headers: { host: "preview.invalid" }, body: enquiry }, res).then(function () {
  if (res.code !== 200 || sent.length !== 2) {
    print("NO AUTO-REPLY: the handler answered " + res.code + " " + JSON.stringify(res.body) + ", emails: " + sent.length);
    return;
  }
  print("Enquiry from: " + source + (mode ? " (" + mode + ")" : ""));
  print("Subject: " + sent[1].subject);
  print("----------------------------------------");
  print(sent[1].text);
  print("----------------------------------------");
}).catch(function (e) { print("PREVIEW FAILED: " + e + "\n" + e.stack); });
