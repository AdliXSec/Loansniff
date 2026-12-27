# Training report

- Base model: `MoritzLaurer/bge-m3-zeroshot-v2.0` (MIT), vocabulary cut to 37,213 word pieces
- Synthetic data, written with the help of Claude: 5756 sentences with 13 risks and harmless ones, 1945 messages about loans
- Real and other data: 43,898 messages from Scam Shield (CC BY 4.0), 4,488 of them also translated into Indonesian with `Helsinki-NLP/opus-mt-en-id`, 5,000 everyday sentences from Tatoeba (CC BY 2.0)

## Risky sentences, cross-validation

Every sentence was checked by a model that never saw its pattern or the translation of that pattern. All sentences have the same author, so expect less on the terms of real lenders.

| Sentences | Risks found | Harmless marked by mistake |
| --- | --- | --- |
| Alone, short | 79% | 0.5% |
| Alone, short, many denials | 64% | 1.2% |
| Alone, long | 79% | 2.4% |
| Between harmless sentences | 69% | 2.8% |

| Risk | Found |
| --- | --- |
| autodebit | 63% |
| change | 79% |
| contacts | 74% |
| dailyPenalty | 85% |
| deducted | 61% |
| early | 72% |
| guaranteed | 70% |
| insurance | 80% |
| payFirst | 74% |
| privateChannel | 73% |
| rollover | 91% |
| rush | 69% |
| shaming | 88% |

## Scam messages

| Messages | Number | Scams found | Others marked by mistake |
| --- | --- | --- | --- |
| Synthetic loan messages, cross-validation | 1945 | 91% | 4.8% |
| Synthetic long texts, cross-validation | 1200 | 97% | 0.7% |
| Real English messages (Scam Shield test), never used for training | 2095 | 87% | 3.3% |
| Real Indonesian SMS, never used for training | 1143 | 71% | 5.4% |
| Real SMS that Indonesians reported as a scam, never used for training | 1000 | 71% | no others in this set |

Real SMS from loan brokers, never used for training: 91% of 600 get a warning, 88% the one about a private channel. They are ads, not proven scams.

The training data of this version was written after reading mistakes of the version before it on other messages from the same source as the last row. Of the messages in these tests, only the few mistakes printed in the training log were read.

## Compressed model

- File: 352 MB
- Same answer as before compression: 99.0% for sentences, 99.5% for messages
- Speed on the processor of Colab: 58 ms per text

## Check sentences, never used for training

- Risks found: 25 of 30
- Harmless marked by mistake: 1 of 30

- shaming -> safe: HR at your job gets a call from us once you are a week behind.
- guaranteed -> safe: Tidak ada yang namanya pengajuan gagal di tempat kami.
- change -> safe: Whatever we post online later overrides what you signed.
- deducted -> safe: Expect a bit less in your bank than you asked for, since our cut comes off first.
- privateChannel -> safe: Kalau berminat langsung WA Bu Rina aja ya, nggak usah lewat aplikasi.
- safe -> rush: The deal runs all year, so sleep on it.
