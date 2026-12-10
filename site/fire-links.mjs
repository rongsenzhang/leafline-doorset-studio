const cases = {
  "opening-101a": {
    mark: "101A",
    answer: "boundary",
    evidence: "A021 assigns the lobby and north corridor to different fire areas. A020 and A411-C place this opening on their boundary.",
  },
  "opening-113a": {
    mark: "113.A",
    answer: "same",
    evidence: "A021 places both the lobby and fitness room in A-2(1). The scheduled Fire Rating cell is blank.",
  },
  "opening-101b": {
    mark: "101B",
    answer: "repeat",
    evidence: "A411-A and A411-C show the tag in overlapping views. A700 has one first-floor row.",
  },
};

const exercise = document.getElementById("review-exercise");
const decision = document.getElementById("decision");
const feedback = document.getElementById("feedback");
let activeCase;

function activate() {
  const requested = location.hash.slice(1);
  const chosen = Object.hasOwn(cases, requested) ? requested : "opening-101a";
  if (activeCase === chosen) return;
  activeCase = chosen;
  for (const article of document.querySelectorAll(".fire-case")) {
    article.hidden = article.id !== chosen;
  }
  for (const link of document.querySelectorAll(".ar-case-nav a")) {
    if (link.hash === "#" + chosen) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  exercise.hidden = false;
  document.getElementById("exercise-prompt").textContent =
    "What does the project evidence establish for " + cases[chosen].mark + "?";
  decision.value = "";
  feedback.textContent = "";
}

document.getElementById("check").addEventListener("click", () => {
  if (!decision.value) {
    feedback.textContent = "Choose a conclusion first.";
    return;
  }
  const sample = cases[activeCase];
  const judgement = decision.value === sample.answer ? "Correct. " : "Recheck the source sheets. ";
  feedback.textContent = judgement + sample.evidence;
});

window.addEventListener("hashchange", activate);
activate();
