it("Checkout", () => {
  cy.visit("/");
  cy.contains("Place order").click();
  cy.get("output").should("have.text", "Order placed");
});
