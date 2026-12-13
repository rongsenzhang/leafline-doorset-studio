/** Recompute from the submitted fields. Neither reviewer decisions nor authority flags are inputs. */
import rules from "./data/assembly-rules-v28.json" with { type: "json" };

export const assemblyRules = rules;
export const combinedStorageKey = "leafline.assembly.combined.v1";
const brief = rules.trainingBrief;
const buildOptions = { P6: "P6 · push, threshold T1", P6B: "P6B · push, threshold T2", P1: "P1 · pull, threshold T1" };
const mounts = Object.fromEntries(Object.entries(rules.closers.ZDC0024A).map(([id, item]) => [id, item.label]));
const classes = Object.fromEntries(Object.keys(brief.documents).map(name => [name, name]));
const field = (key, label, value, type = "reference") => ({ key, label, value, type });
const select = (key, label, value, options) => ({ key, label, value, options: { ...options, unknown: "Unconfirmed" } });

export const combinedGroups = [
  { title: "Leaf and closer", fields: [
    field("opening", "Opening mark", "L1-04", "mark"),
    select("profile", "Construction", "A.01", { "A.01": "Prima 54 mm · A.01", other: "Other configuration" }),
    field("widthMm", "Leaf width (mm)", "1000", "number"),
    field("heightMm", "Leaf height (mm)", "2100", "number"),
    field("massKg", "Finished leaf mass (kg)", "72", "number"),
    select("closer", "Closer model", "ZDC0024A", { ZDC0024A: "Zoo ZDC0024A", ZDC0024: "Zoo ZDC0024 · original" }),
    select("mount", "Fitting position", "fig6", mounts),
  ] },
  { title: "Jurisdiction and dates", fields: [
    select("jurisdiction", "Project jurisdiction", "england", { england: "England", wales: "Wales", scotland: "Scotland", ni: "Northern Ireland" }),
    field("reviewDate", "Evidence review date", "2029-09-03", "date"),
    field("noticeDate", "Notice or full-plans application", "2029-09-02", "date"),
    field("progressDate", "Sufficient progress achieved, if evidenced", "", "date"),
  ] },
  { title: "Fire and smoke records", fields: [
    select("fireClass", "Submitted performance", "FD60", classes),
    field("fireRef", "Fire test reference", "DEMO-BS-60"),
    field("classificationRef", "EN 13501-2 classification reference", ""),
    field("smokeRef", "Ambient smoke test reference", ""),
    select("fireBuild", "Build in the fire record", "P6", buildOptions),
  ] },
  { title: "Acoustic record", fields: [
    select("descriptor", "Result and scope", "Rw", { Rw: "Rw · complete doorset", leaf: "Rw · leaf only", room: "DnT,w · rooms" }),
    field("testedDb", "Recorded result (dB)", "35", "number"),
    field("acousticRef", "Acoustic report reference", "DEMO-A-35"),
    select("acousticBuild", "Build in the acoustic record", "P6B", buildOptions),
  ] },
];
const fields = combinedGroups.flatMap(group => group.fields);
export const combinedDefaults = Object.freeze(Object.fromEntries(fields.map(f => [f.key, f.value])));
export const combinedExamples = {
  enquiry: combinedDefaults,
  revised: {
    ...combinedDefaults, mount: "fig1", fireClass: "E60 Sa", fireRef: "DEMO-EN-1634-1",
    classificationRef: "DEMO-EN-13501-2", smokeRef: "DEMO-EN-1634-3", fireBuild: "P1",
    acousticBuild: "P1", acousticRef: "DEMO-A-35-P1",
  },
  earlier: {
    ...combinedDefaults, noticeDate: "2029-08-31", progressDate: "2029-09-01",
    fireClass: "FD60S", smokeRef: "DEMO-BS-S", acousticBuild: "P6", acousticRef: "DEMO-A-35-P6",
  },
};

function clean(field, value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (field.options) return Object.hasOwn(field.options, text) ? text : "unknown";
  if (field.type === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
    const date = new Date(text + "T00:00:00Z");
    return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(text) ? text : "";
  }
  if (field.type === "number") return /^\d{1,6}(\.\d{1,3})?$/.test(text) && Number(text) > 0 ? text : "";
  if (/^(?:tbc|tbd|unknown|pending|none|n\/?a|not (?:known|provided|applicable)|to (?:follow|be confirmed))$/i.test(text)) return "";
  if (field.type === "mark") return /^[a-z\d][a-z\d._/-]{0,31}$/i.test(text) ? text : "";
  return /^[a-z\d][a-z\d ._/-]{0,79}$/i.test(text) ? text : "";
}

function result(id, title, state, owner, summary, ...sourceIds) {
  return { id, title, state, owner, summary, sourceIds };
}

function closer(v) {
  const limit = rules.closers[v.closer]?.[v.mount];
  const finding = (state, message) => result("closer", "Closer and fitting position", state, "Technical", message,
    ...(v.closer === "ZDC0024" ? ["LEGACY", "CLOSER"] : ["CLOSER"]));
  if (v.closer === "ZDC0024") {
    const headline = rules.closerHeadline[v.closer];
    if (+v.widthMm > headline.maxWidthMm || +v.massKg > headline.maxMassKg) {
      return finding("outside", "The original ZDC0024 exceeds a headline limit of " + headline.maxWidthMm + " mm or " + headline.maxMassKg + " kg. Review the selection and obtain the mounting table for that model.");
    }
    return finding("missing", "The original ZDC0024 sheet gives headline limits only. Obtain the mounting table for that exact model. The A-series figures belong to a different product.");
  }
  if (!limit) return finding("missing", "Confirm the exact closer and fitting position. Fig 61 here covers a frame with no head projection.");
  const missing = !v.widthMm || !v.massKg;
  const overs = [];
  if (+v.widthMm > limit.maxWidthMm) overs.push(v.widthMm + " mm exceeds " + limit.maxWidthMm + " mm");
  if (+v.massKg > limit.maxMassKg) overs.push(v.massKg + " kg exceeds " + limit.maxMassKg + " kg");
  if (v.widthMm && +v.widthMm < limit.minTestWidthMm) overs.push(v.widthMm + " mm falls below the " + limit.minTestWidthMm + " mm opening-force test width");
  if (overs.length) return finding("outside", limit.label + ". " + overs.join(" and ") + ". Review the closer selection and mounting evidence.");
  if (missing) return finding("missing", "Confirm both leaf width and finished mass for this mounting.");
  return finding("within", limit.label + ". Published width range for this screen is " + limit.minTestWidthMm + "–" + limit.maxWidthMm + " mm, with mass up to " + limit.maxMassKg + " kg. Verify actual forces and permitted hardware on the complete doorset.");
}

function envelope(v) {
  const profile = rules.profiles[v.profile];
  const finding = (state, message) => result("size", "Leaf size and construction", state, "Technical", message, "PRIMA", "ISSUE");
  if (!profile) return finding("missing", "Select the controlled assessment for this construction. Only the A.01 configuration is modelled.");
  const w = Number(v.widthMm), h = Number(v.heightMm);
  const [minW, minH] = profile.plotMinimumMm;
  const [[wa, ha], [wb, hb]] = profile.upperCornersMm;
  if (w > wb || h > ha) return finding("outside", "A dimension exceeds the outer extent of Fig A.01. Ask Technical for the applicable leaf and seal assessment.");
  if (w < minW || h < minH) return finding("missing", "Provide both leaf dimensions within the plotted range. Values below the axes require a separate assessment.");
  // Compare the upper segment without rounding a limiting height up to the next millimetre.
  const limit = ha - Math.max(0, w - wa) * (ha - hb) / (wb - wa);
  const cap = Math.floor(limit * 1000) / 1000;
  const text = "At " + w + " mm wide, the A.01 graph gives an estimated upper height of " + cap + " mm. The proposed leaf is " + h + " mm high. ";
  if (h > limit) return finding("outside", text + "Request a revised design or separate assessment.");
  if (!v.reviewDate || v.reviewDate < profile.issued || v.reviewDate > profile.printedEnd)
    return finding("missing", text + "Obtain an assessment current at the review date.");
  return finding("review", text + "This BS 476-22 size screen is specific to A.01. Verify lippings, intumescent seals and all other conditions in the current controlled report.");
}

function pathway(v) {
  const { change, progressBefore } = rules.england;
  const finding = (state, text, route = "unresolved") => ({
    ...result("route", "England guidance", state, "Compliance", text, "CIRCULAR", "ADB"), route,
  });
  if (v.jurisdiction !== "england") return finding("missing", "Obtain the applicable local route. This date test covers England only.");
  if (!v.reviewDate || !v.noticeDate || v.noticeDate > v.reviewDate)
    return finding("missing", "Confirm a notice or application date on or before the evidence review.");
  if (v.noticeDate >= change) return finding("review", "The 2029 amendment applies to this worked notice. Check the EN classification or refer alternative assessment evidence to a specialist.", "amended");
  if (v.reviewDate < change) return finding("review", "This review precedes the amendment. Check the earlier guidance and reassess if the programme changes.", "earlier");
  if (!v.progressDate || v.progressDate > v.reviewDate)
    return finding("missing", "Verify sufficient progress by the review date and before 2 March 2030. Earlier notice alone leaves the route unresolved.");
  if (v.progressDate >= progressBefore)
    return finding("review", "Sufficient progress falls outside the transition. Review the amended guidance.", "amended");
  return finding("review", "Prior notice and timely progress are recorded. Compliance must verify both before relying on the earlier guidance.", "transition");
}

function fireEvidence(v, route) {
  const doc = brief.documents[v.fireClass];
  const finding = (state, text) => result("class", "Fire and smoke evidence", state, "Compliance", text, "CASE", "ADB");
  if (!doc) return finding("missing", "Record a supported classification or refer the complete assessment to Compliance.");
  if (route === "amended" && doc.basis === "national")
    return finding("outside", "The submitted " + v.fireClass + " label alone cannot establish an EN class. Obtain a separate classification and supporting tests, or refer an alternative assessment.");
  if (doc.minutes < brief.minutes) return finding("outside", v.fireClass + " falls below the " + brief.minutes + "-minute project brief.");
  if (brief.ambientSmoke && !doc.ambientSmoke)
    return finding("missing", "The project also requests ambient smoke control. Confirm the relevant smoke classification and supporting report.");
  const required = [];
  if (doc.basis === "en" && !v.classificationRef) required.push("EN 13501-2 classification");
  if (!v.fireRef) required.push(doc.basis === "en" ? "EN 1634-1 fire test" : "national fire test");
  if (brief.ambientSmoke && !v.smokeRef) required.push(doc.basis === "en" ? "EN 1634-3 smoke test" : "ambient smoke test");
  if (required.length) return finding("missing", "Request references for " + required.join(", ") + ".");
  return finding("review", "Inspect the " + v.fireClass + " record and underlying reports for both directions and the installed configuration. This check reads entered fields only.");
}

function certificate(v) {
  const cert = rules.certificate;
  const inDate = v.reviewDate >= cert.revised && v.reviewDate <= cert.printedEnd;
  const en = brief.documents[v.fireClass]?.basis === "en";
  const period = inDate ? "Review falls within the printed dates." : "The review date is absent or outside the printed period ending 16 April 2029.";
  const action = en ? "This historic BS 476-22 listing cannot support the submitted EN class. Check its independent evidence." : "Obtain the applicable controlled issue and confirm its status with the issuer.";
  return result("certificate", "IFCC 1486 · Issue 15", inDate || en ? "review" : "missing", "Compliance", period + " " + action, "ISSUE", "DIRECTORY");
}

function sound(v) {
  const finding = (state, message) => result("sound", "Acoustic requirement", state, "Acoustics", message, "CASE", "SOUND");
  if (v.descriptor === "unknown" || !v.testedDb) return finding("missing", "Request the acoustic result, descriptor and tested scope.");
  if (v.descriptor !== "Rw") return finding("outside", "This enquiry requires a laboratory Rw for the complete doorset. Room separation and leaf-only results use a different scope.");
  if (+v.testedDb < brief.minimumRwDb) return finding("outside", "The recorded " + v.testedDb + " dB falls below the " + brief.minimumRwDb + " dB project minimum.");
  if (!v.acousticRef) return finding("missing", "Obtain the complete doorset acoustic report reference.");
  return finding("review", "The recorded Rw of " + v.testedDb + " dB meets the sample target numerically. Verify the scope of " + v.acousticRef + ".");
}

function sameBuild(v) {
  const fire = brief.builds[v.fireBuild], acoustic = brief.builds[v.acousticBuild];
  const finding = (state, message) => result("pair", "One construction across both records", state, "Technical", message, "CASE", "ADB", "SOUND");
  if (!fire || !acoustic) return finding("missing", "Identify the construction in both reports, including the seals, glazing, frame and hardware.");
  const fields = { profile: "core and frame", widthMm: "width", heightMm: "height", massKg: "mass", closer: "closer", mount: "mounting", threshold: "threshold seal", glazing: "glazing" };
  const diff = Object.keys(fields).filter(key => fire[key] !== acoustic[key]);
  if (diff.length) return finding("outside", "The fire and acoustic records differ on " + diff.map(key => fields[key]).join(", ") + ". Request evidence for the same build.");
  const proposal = { ...v, threshold: "T1", glazing: "none" };
  for (const key of Object.keys(fields)) {
    if (!proposal[key] || proposal[key] === "unknown") return finding("missing", "Confirm the proposed " + fields[key] + " and recheck both reports.");
  }
  const changed = Object.keys(fields).filter(key => typeof fire[key] === "number" ? fire[key] !== Number(proposal[key]) : fire[key] !== proposal[key]);
  if (changed.length) return finding("outside", "The two records agree with each other but differ from the proposed " + changed.map(key => fields[key]).join(", ") + ". Obtain evidence covering the changes.");
  return finding("review", "Both sample records describe the proposed " + v.fireBuild + " build. Check the full reports, including frame, seals, glazing and hardware, before any decision.");
}

export function evaluateCombined(input = combinedDefaults) {
  const inputs = Object.fromEntries(fields.map(f => [f.key, clean(f, input?.[f.key])]));
  const route = pathway(inputs);
  const checks = [closer(inputs), sameBuild(inputs), route, fireEvidence(inputs, route.route), certificate(inputs), envelope(inputs), sound(inputs)];
  if (!inputs.opening) checks.unshift(result("mark", "Opening mark", "missing", "Estimating", "Supply a valid project opening mark before handover.", "CASE"));
  const blockers = checks.filter(c => ["outside", "missing"].includes(c.state));
  const sourceIds = [...new Set(checks.flatMap(c => c.sourceIds))];
  return {
    opening: inputs.opening, title: "Combined evidence review", inputs, reviewDate: inputs.reviewDate || null,
    status: blockers.some(c => c.state === "outside") ? "hold" : blockers.length ? "clarify" : "review",
    checks, sourceIds, sources: Object.fromEntries(sourceIds.map(id => [id, rules.sources[id]])),
    owners: [...new Set((blockers.length ? blockers : checks).map(c => c.owner))],
    ruleVersion: rules.version, productionReleased: false,
  };
}
