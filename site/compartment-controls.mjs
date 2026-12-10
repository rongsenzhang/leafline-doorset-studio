const byId = id => document.getElementById(id);
try {
  const response = await fetch("data/compartment-controls.json");
  if (!response.ok) throw Error();
  const {models} = await response.json();
  const model = byId("model"), opening = byId("opening");
  for (const door of models.correct.doors) opening.add(new Option(door.door, door.door));
  opening.value = "323482";
  function render() {
    const result = models[model.value];
    const row = result.doors.find(d => d.door === opening.value);
    const known = result.doors.filter(d => d.relation !== "unresolved").length;
    byId("totals").textContent = known + " of " + result.doors.length + " doors have resolved area assignments on both sides. " + result.issueFocusNodes.length + " room and door exceptions match the author’s report.";
    byId("host").textContent = "Door " + row.door + " → wall " + row.wall;
    byId("relationship").textContent = {unresolved:"One or more assignments are missing.", "same assigned area":"Both rooms share an assigned area.", "different assigned areas":"The rooms have different assigned areas."}[row.relation];
    byId("sides").replaceChildren(...row.sides.map(s => {
      const li = document.createElement("li");
      li.textContent = "Room " + s.room + " → " + (s.areaStep ? "area " + s.area + " (IFC #" + s.areaStep + ")" : "no resolved compartment assignment");
      return li;
    }));
    byId("clause").textContent = "Door reaction class " + row.reactionClass + (row.matchesResearchClassList ? " appears in" : " falls outside") + " the author’s class list for article 4.92(2).";
    byId("duration").textContent = "The model assigns " + row.modelledDoorResistanceMinutes + " minutes to the door and " + row.modelledWallResistanceMinutes + " to the host wall. The author’s reaction-class rule does not test either duration.";
    byId("steps").textContent = "Door #" + row.doorStep + " · fill #" + row.fillsStep + " · opening #" + row.openingStep + " · void #" + row.voidsStep + ". Wall GlobalId " + row.wallGuid + ". Space boundary records " + row.sides.map(s => "#" + s.boundaryStep).join(", ") + ".";
  }
  model.disabled = opening.disabled = false;
  model.addEventListener("change", render);
  opening.addEventListener("change", render);
  render();
} catch {
  byId("control-status").textContent = "Could not load the model records. Open the evidence JSON below or reload.";
}
