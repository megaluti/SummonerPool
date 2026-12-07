import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  throw new Error("Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY for integration tests.");
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const createdUsers = [];
let poolId;
const clients = [];
const testCardIds = [];

async function createTestUser(label) {
  const email = `riftbound-test-${randomUUID()}@example.com`;
  const password = `T-${randomUUID()}aA1!`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: label },
  });
  if (error) throw error;
  createdUsers.push(data.user.id);
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  clients.push(client);
  return { id: data.user.id, email, password, client };
}

async function signInOnAnotherDevice(user) {
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw error;
  clients.push(client);
  return client;
}

function checked(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

async function invite(adminClient, pool, email) {
  const invitation = checked(await adminClient.from("pool_invitations")
    .insert({ pool_id: pool, email, role: "member" }).select("id").single(), "Create invitation");
  return invitation.id;
}

async function run() {
  const [owner, member, borrower, outsider] = await Promise.all([
    createTestUser("Pool owner"),
    createTestUser("Second member"),
    createTestUser("Third member"),
    createTestUser("Unaffiliated user"),
  ]);
  const secondDevice = await signInOnAnotherDevice(owner);
  const ownerClient = owner.client;
  const memberClient = member.client;
  const borrowerClient = borrower.client;
  const { data: pool, error: poolError } = await ownerClient.rpc("create_pool", { p_name: "Integration test pool" });
  if (poolError) throw poolError;
  poolId = pool;
  for (const user of [member, borrower]) {
    const invitationId = await invite(ownerClient, poolId, user.email);
    checked(await user.client.rpc("accept_pool_invitation", { p_invitation_id: invitationId }), "Accept invitation");
  }

  checked(await ownerClient.rpc("add_card_copies", {
    p_pool_id: poolId,
    p_card: { card_id: "integration-card-1", name: "Integration Test Card", set_id: "TST", image_url: "", rarity: "Test" },
    p_quantity: 4,
  }), "Register copies");
  const allCopies = checked(await ownerClient.from("copies").select("id,card_id,owner_id,holder_id,deck_id").eq("pool_id", poolId), "Read registered copies");
  assert.equal(allCopies.length, 4, "Bulk entry should create four distinct physical copies.");

  const { data: secondDeviceRows, error: secondDeviceError } = await secondDevice.from("copies")
    .select("id").eq("pool_id", poolId);
  if (secondDeviceError) throw secondDeviceError;
  assert.equal(secondDeviceRows.length, 4, "A separate signed-in client sees persisted pool inventory.");

  const decks = [];
  for (const name of ["Race deck A", "Race deck B", "Quantity cap deck"]) {
    const { data: deckId, error } = await ownerClient.rpc("create_deck", { p_pool_id: poolId, p_name: name });
    if (error) throw error;
    decks.push(deckId);
    checked(await ownerClient.from("deck_requests").insert({
      pool_id: poolId, deck_id: deckId, card_id: "integration-card-1", card_name: "Integration Test Card", quantity: 1,
    }), "Create deck request");
  }

  const sameCopyRace = await Promise.all([
    ownerClient.rpc("allocate_copy", { p_copy_id: allCopies[0].id, p_deck_id: decks[0] }),
    secondDevice.rpc("allocate_copy", { p_copy_id: allCopies[0].id, p_deck_id: decks[1] }),
  ]);
  assert.equal(sameCopyRace.filter((result) => !result.error).length, 1, "Only one concurrent deck can reserve a physical copy.");

  const quantityRace = await Promise.all([
    ownerClient.rpc("allocate_copy", { p_copy_id: allCopies[1].id, p_deck_id: decks[2] }),
    secondDevice.rpc("allocate_copy", { p_copy_id: allCopies[2].id, p_deck_id: decks[2] }),
  ]);
  assert.equal(quantityRace.filter((result) => !result.error).length, 1, "Concurrent allocations cannot exceed a card's requested quantity.");
  const cappedCopies = checked(await ownerClient.from("copies").select("id").eq("deck_id", decks[2]), "Verify quantity cap");
  assert.equal(cappedCopies.length, 1);

  const { data: unauthorizedRows, error: unauthorizedError } = await outsider.client.from("copies")
    .select("id").eq("pool_id", poolId);
  if (unauthorizedError) throw unauthorizedError;
  assert.equal(unauthorizedRows.length, 0, "RLS must hide pool copies from a non-member.");
  const unauthorizedTransfer = await outsider.client.rpc("transfer_copy_ownership", {
    p_copy_id: allCopies[3].id, p_new_owner_id: outsider.id,
  });
  assert.ok(unauthorizedTransfer.error, "A non-member cannot call pool mutation RPCs.");

  const independentCopyId = allCopies[3].id;
  const { error: handoverError } = await ownerClient.rpc("request_loan_handover", {
    p_copy_id: independentCopyId, p_to_holder: borrower.id,
  });
  if (handoverError) throw handoverError;
  const { data: loan, error: loanError } = await ownerClient.from("loan_requests")
    .select("id").eq("copy_id", independentCopyId).eq("status", "pending").single();
  if (loanError) throw loanError;
  checked(await borrowerClient.rpc("confirm_loan_handover", { p_loan_id: loan.id }), "Confirm handover");
  let independent = checked(await ownerClient.from("copies").select("owner_id,holder_id").eq("id", independentCopyId).single(), "Check independent possession");
  assert.equal(independent.owner_id, owner.id, "Handover must not change ownership.");
  assert.equal(independent.holder_id, borrower.id);
  checked(await ownerClient.rpc("transfer_copy_ownership", {
    p_copy_id: independentCopyId, p_new_owner_id: member.id,
  }), "Transfer ownership while the copy is loaned");
  independent = checked(await ownerClient.from("copies").select("owner_id,holder_id").eq("id", independentCopyId).single(), "Check independent ownership");
  assert.equal(independent.owner_id, member.id);
  assert.equal(independent.holder_id, borrower.id, "Ownership transfer must not change the current physical holder.");
  checked(await borrowerClient.rpc("request_loan_return", { p_loan_id: loan.id }), "Request return");
  checked(await memberClient.rpc("confirm_loan_return", { p_loan_id: loan.id }), "Confirm return");
  independent = checked(await ownerClient.from("copies").select("owner_id,holder_id").eq("id", independentCopyId).single(), "Check returned copy");
  assert.equal(independent.owner_id, member.id);
  assert.equal(independent.holder_id, member.id);

  await checkPasswordRecovery(member);
  await checkCatalogDecksAndWants({ owner, member, outsider });

  console.log("Integration checks passed: persistence, RLS, allocation races, ownership/possession independence, confirmed loan return, password recovery tokens, bulk import, deck validation/sharing and want list access.");
}

function anonClient() {
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  clients.push(client);
  return client;
}

// Supabase Auth issues and checks the recovery token; this verifies the
// guarantees the reset page relies on against a real project.
async function checkPasswordRecovery(user) {
  const unknown = await anonClient().auth.resetPasswordForEmail(`nobody-${randomUUID()}@example.com`);
  assert.equal(unknown.error, null, "Requesting a reset for an unknown email must look like success.");

  const link = checked(await admin.auth.admin.generateLink({ type: "recovery", email: user.email }), "Generate recovery link");
  const token = link.properties.hashed_token;
  const resetClient = anonClient();
  checked(await resetClient.auth.verifyOtp({ token_hash: token, type: "recovery" }), "Verify recovery token");
  const newPassword = `N-${randomUUID()}aA1!`;
  checked(await resetClient.auth.updateUser({ password: newPassword }), "Update password with recovery session");
  const reused = await anonClient().auth.verifyOtp({ token_hash: token, type: "recovery" });
  assert.ok(reused.error, "A recovery token must work only once.");
  const bogus = await anonClient().auth.verifyOtp({ token_hash: "0".repeat(56), type: "recovery" });
  assert.ok(bogus.error, "An unknown recovery token must be rejected.");
  const signIn = await anonClient().auth.signInWithPassword({ email: user.email, password: newPassword });
  assert.equal(signIn.error, null, "The new password must work.");
  user.password = newPassword;
}

async function checkCatalogDecksAndWants({ owner, member, outsider }) {
  const prefix = `itest-${randomUUID().slice(0, 8)}`;
  const card = (n, name, type, extra = {}) => ({ id: `${prefix}-${n}`, code: `ZZT-${String(900 + n).padStart(3, "0")}`, name: `${name} ${prefix}`, set_id: "ZZT", type, ...extra });
  const cards = [
    card(1, "Legend", "Legend", { domains: ["Mind", "Body"] }),
    card(2, "Champion", "Unit", { supertype: "Champion", domains: ["Mind"], energy: 4, might: 4, power: 1 }),
    card(3, "Spell", "Spell", { domains: ["Body"], energy: 2, power: 1 }),
    card(4, "Battlefield", "Battlefield"),
    card(5, "Mind Rune", "Rune", { domains: ["Mind"] }),
  ];
  checked(await admin.from("cards").upsert(cards), "Seed test cards");
  testCardIds.push(...cards.map((c) => c.id));
  const anonWrite = await anonClient().from("cards").insert(card(9, "Nope", "Spell"));
  assert.ok(anonWrite.error, "Browsers must not write the card catalog.");

  const added = checked(await owner.client.rpc("bulk_add_card_copies", { p_pool_id: poolId, p_entries: [{ card_id: cards[2].id, quantity: 2 }, { card_id: cards[2].id, quantity: 1 }], p_mode: "add" }), "Bulk add copies");
  assert.deepEqual(added, { added: 3, removed: 0 });
  const replaced = checked(await owner.client.rpc("bulk_add_card_copies", { p_pool_id: poolId, p_entries: [{ card_id: cards[2].id, quantity: 1 }], p_mode: "replace" }), "Bulk replace copies");
  assert.deepEqual(replaced, { added: 0, removed: 2 });
  const unknown = await owner.client.rpc("bulk_add_card_copies", { p_pool_id: poolId, p_entries: [{ card_id: "missing", quantity: 1 }], p_mode: "add" });
  assert.ok(unknown.error, "Unknown cards are rejected by the server.");

  const deckId = checked(await member.client.rpc("create_deck", { p_pool_id: poolId, p_name: "Validation deck" }), "Create deck");
  const validation = checked(await member.client.rpc("save_deck_list", { p_deck_id: deckId, p_entries: [
    { card_id: cards[0].id, section: "legend", quantity: 1 }, { card_id: cards[1].id, section: "champion", quantity: 1 },
    { card_id: cards[2].id, section: "main", quantity: 3 }, { card_id: cards[3].id, section: "main", quantity: 1 },
    { card_id: cards[4].id, section: "rune", quantity: 12 }, { card_id: cards[2].id, section: "maybe", quantity: 5 },
  ] }), "Save draft deck");
  assert.equal(validation.valid, false);
  assert.deepEqual(validation.issues.map((issue) => issue.code), ["wrong_type", "section_count", "section_count", "rune_domains"]);
  const stored = checked(await member.client.from("decks").select("is_valid,share_token").eq("id", deckId).single(), "Read deck status");
  assert.equal(stored.is_valid, false, "Drafts are stored as invalid.");

  const token = checked(await member.client.rpc("set_deck_sharing", { p_deck_id: deckId, p_enabled: true }), "Share deck");
  const shared = checked(await anonClient().rpc("get_shared_deck", { p_token: token }), "Read shared deck anonymously");
  assert.equal(shared.name, "Validation deck");
  checked(await member.client.rpc("set_deck_sharing", { p_deck_id: deckId, p_enabled: false }), "Unshare deck");
  assert.equal(checked(await anonClient().rpc("get_shared_deck", { p_token: token }), "Read unshared deck"), null);
  const outsiderSave = await outsider.client.rpc("save_deck_list", { p_deck_id: deckId, p_entries: [] });
  assert.ok(outsiderSave.error, "Non-members cannot edit decks.");

  checked(await owner.client.from("want_list_items").insert({ pool_id: poolId, card_id: cards[1].id, quantity: 2, note: "integration" }), "Add want");
  checked(await member.client.rpc("bulk_upsert_want_items", { p_pool_id: poolId, p_entries: [{ card_id: cards[2].id, quantity: 2 }], p_mode: "add" }), "Bulk add wants");
  const memberView = checked(await member.client.from("want_list_items").select("user_id").eq("pool_id", poolId), "Member reads want list");
  assert.equal(memberView.length, 2, "Members see every want in the pool.");
  const foreignUpdate = checked(await member.client.from("want_list_items").update({ quantity: 9 }).eq("user_id", owner.id).select("id"), "Try to edit another member's want");
  assert.equal(foreignUpdate.length, 0, "Members cannot edit other members' wants.");
  const outsiderView = checked(await outsider.client.from("want_list_items").select("id").eq("pool_id", poolId), "Outsider reads want list");
  assert.equal(outsiderView.length, 0, "Non-members cannot read the want list.");
}

try {
  await run();
} finally {
  if (poolId) {
    const { error } = await admin.from("pools").delete().eq("id", poolId);
    if (error) console.error("Test pool cleanup failed:", error.message);
  }
  if (testCardIds.length) {
    const { error } = await admin.from("cards").delete().in("id", testCardIds);
    if (error) console.error("Test card cleanup failed:", error.message);
  }
  for (const id of createdUsers) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.error(`Test user cleanup failed (${id}):`, error.message);
  }
  for (const client of clients) await client.auth.signOut();
}
