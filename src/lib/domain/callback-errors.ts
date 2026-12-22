const messages: Record<string, string> = {
  callback_not_found: "Återkomsten finns inte längre.",
  callback_not_open: "Återkomsten är redan avslutad.",
  callback_not_due: "Återkomsten kan tas först när tiden är inne.",
  callback_already_claimed: "En kollega har redan tagit återkomsten.",
  callback_team_required: "Det finns inget team att lägga återkomsten på. Välj att du själv ringer tillbaka.",
  callback_team_permission_required: "Återkomsten tillhör ett annat team.",
  callback_list_permission_required: "Du är inte med på återkomstens ringlista.",
  callback_role_required: "Din roll kan inte ta återkomster.",
  callback_permission_required: "Bara den som har återkomsten eller en administratör kan ändra den.",
  callback_reassign_permission_required: "Bara teamets ledare eller en administratör kan omfördela återkomsten.",
  callback_assignee_not_active: "Personen är inte aktiv i företaget.",
  callback_assignee_not_in_team: "Personen är inte med i återkomstens team.",
  callback_assignee_not_on_list: "Personen är inte med på återkomstens ringlista. Dela listan med personen först.",
  callback_scope_not_allowed: "Ringlistan tillåter inte den typen av återkomst.",
  callback_details_invalid: "Välj en tid framåt för återkomsten.",
  personal_callback_owner_required: "Återkomsten är personlig och tillhör en kollega.",
  future_snooze_required: "Välj en tid framåt.",
  list_work_permission_required: "Du är inte med på ringlistan.",
  customer_write_permission_required: "Du kan inte boka återkomster för den här kunden.",
};

/** Databasens kod i klartext. En okänd kod visas inte som den är: den säger ingenting för den som läser. */
export function callbackErrorText(message: string | null | undefined) {
  const code = Object.keys(messages).find((key) => message?.includes(key));
  return code ? messages[code] : "Återkomsten kunde inte ändras. Försök igen.";
}
