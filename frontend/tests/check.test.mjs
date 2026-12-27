import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, hide, risks, sentences, verdict } from '../src/lib/check.js';

test('numbers, addresses and links are hidden, amounts and hours are not', () => {
  assert.equal(hide('Chat 0812-3344-1290 or +44 7700 900123, me@mail.com, bit.ly/a1 now'), 'Chat [phone] or [phone], [email], [link] now');
  assert.equal(hide('NIK 3201123456780001, rek 1234567890, kartu 4111 1111 1111 1111'), 'NIK [number], rek [number], kartu [number]');
  for (const text of ['Rp10.000.000, 3x Rp390,000, 0,3% per hari', 'Buka 08.00 - 17.00, telepon 157', 'Rp500000000 tenor 12 bulan']) assert.equal(hide(text), text);
});

test('sentences put together are the text again', () => {
  const text = 'Hai Kak, ini tawaran.\nBunga 0.5% per hari! Hubungi kami di a.b? 1. Dana diterima utuh. 2. Denda Rp25.000 satu kali.\n\nOke.';
  assert.deepEqual(sentences(text), ['Hai Kak, ini tawaran.\n', 'Bunga 0.5% per hari! ', 'Hubungi kami di a.b? ', '1. Dana diterima utuh. ', '2. Denda Rp25.000 satu kali.\n\nOke.']);
  for (const odd of ['', '\n\n', 'a', '...', 'x. '.repeat(900), 'Ini kalimat biasa saja. '.repeat(240)]) {
    assert.equal(sentences(odd).join(''), odd);
    assert.ok(sentences(odd).length <= 150);
  }
});

const reply = (status, data) => async () => new Response(JSON.stringify(data), { status });

test('the answer of the model is put next to the text', async () => {
  let sent;
  const send = async (_, options) => {
    sent = JSON.parse(options.body);
    return new Response(JSON.stringify({ message: { kind: 'scam', score: 1 }, clauses: [{ part: 1, kind: 'payFirst' }], checked: 2 }));
  };
  const got = await ask('Halo semua pelanggan. Uangnya ke 0812 3344 1290 dulu ya.', { send, api: 'https://api.example' });
  assert.deepEqual(sent.parts, ['Halo semua pelanggan. ', 'Uangnya ke [phone] dulu ya.']);
  assert.deepEqual(got, { state: 'done', message: 'scam', clauses: [{ id: 'payFirst', quote: 'Uangnya ke 0812 3344 1290 dulu ya.' }], checked: 2, total: 2 });
});

test('a model that does not answer is not an error of the page', async () => {
  assert.deepEqual(await ask('Halo', { send: reply(503, { error: 'busy' }) }), { state: 'failed', why: 'busy' });
  assert.deepEqual(await ask('Halo', { send: reply(429, { error: 'too many' }) }), { state: 'failed', why: 'busy' });
  assert.deepEqual(await ask('Halo', { send: reply(503, { error: 'no model' }) }), { state: 'failed', why: 'off' });
  assert.deepEqual(await ask('Halo', { send: async () => { throw new TypeError('offline'); } }), { state: 'failed', why: 'off' });
  assert.deepEqual(await ask('Halo', { send: async () => new Response('<html>') }), { state: 'failed', why: 'off' });
});

test('findings of the model and of the patterns come together', () => {
  const text = 'Buruan! Aplikasi akan mengakses kontak Anda. Kirim uangnya dulu.';
  const done = { state: 'done', message: 'safe', clauses: [{ id: 'payFirst', quote: 'Kirim uangnya dulu.' }, { id: 'contacts', quote: 'Aplikasi akan mengakses kontak Anda.' }] };
  const found = risks(text, done);
  assert.deepEqual(found.map((x) => [x.id, x.by]), [['payFirst', 'model'], ['contacts', 'both'], ['rush', 'rule']]);
  assert.equal(verdict(found, done), 'danger');
  assert.equal(verdict([], { ...done, message: 'scam' }), 'scam');
  assert.equal(verdict(risks('Buruan!', done), { ...done }), 'danger');
  assert.equal(verdict(risks('Buruan!', { state: 'failed' }), { state: 'failed' }), 'none');
});
