export const flows = [
  async (page, click, see) => {
    await click("Best available");
    await click("Reserve seats");
    await see("Reservation confirmed for 19:30");
    page.once("dialog", (d) => d.accept());
    await click("Cancel booking");
    await see("64 open seats");
  },
];
