# LoanSniff

**Real loan offer or scam?** Paste a message, an ad or a contract about a loan. A language model trained for this
project looks for signs of a scam and marks the risky sentences. Then see what the loan really costs.

![A scam message is recognised, with what to do next](screenshots/1-scam-check.png)

Started on 26 December 2026 for the Global FinTech Innovation Challenge 2026.

**Try it:** https://loansniff.vercel.app

## What it does

- **Judges the whole message:** does it resemble a loan scam?
- **Marks risky sentences**, also inside a long contract: 13 kinds, such as access to your contacts, paying before
  the loan arrives, or terms that can change at any time. Each comes with the reason and a question to ask.
- **Says what to do next**, and where to report a scam in Indonesia.
- **Prints the real receipt:** what you receive, what you pay, and the real cost per year, compared with the legal
  limit for licensed Indonesian lending platforms.
- **Shows what a late payment costs**, day by day.
- **A quiz:** pick the cheapest of three offers, five times.

Reads offers in English and Indonesian. Works on a phone and on a computer.

## The model

One multilingual transformer (XLM-R large, from
[`MoritzLaurer/bge-m3-zeroshot-v2.0`](https://huggingface.co/MoritzLaurer/bge-m3-zeroshot-v2.0), MIT) with its
vocabulary cut to Indonesian and English, fine-tuned for two tasks at once:

1. **Message:** safe, ad or scam, for the whole text.
2. **Sentence:** one of 13 risks, or none.

| Training data | Licence |
| --- | --- |
| Messages from [Scam Shield](https://huggingface.co/datasets/rasheq/scam-shield-sms), partly translated into Indonesian with [`opus-mt-en-id`](https://huggingface.co/Helsinki-NLP/opus-mt-en-id) | CC BY 4.0; model Apache 2.0 |
| Sentences and messages about loans, written for this project with the help of Claude (`backend/ml/data`) | |
| Everyday sentences from [Tatoeba](https://tatoeba.org) | CC BY 2.0 |

Real Indonesian messages from
[IndonesianSMSSpamDetector](https://github.com/nadyatyandra/IndonesianSMSSpamDetector) and
[ina-sms-classifier](https://github.com/ekaputra07/ina-sms-classifier) were used **only to test** it. They have no
licence, so they are not part of the training or of this repository.

### Results

| Test | Scams found | Others marked by mistake |
| --- | --- | --- |
| Loan messages written for this project, cross-validation | 91% | 4.8% |
| 2,095 real English messages (Scam Shield test) | 87% | 3.3% |
| 1,143 real Indonesian SMS | 71% | 5.4% |
| 1,000 real SMS that Indonesians reported as a scam | 71% | no others in this set |

None of these real messages were used for training. The training data of this version was written after reading mistakes
of the version before it on other messages from the source of the last row, so expect a little less elsewhere. Some of
those reports are not loan scams at all: gambling ads count as ads here, not as scams.

For risky sentences, the model alone finds 79% of short ones (0.5% false alarms) and 69% of those between harmless
sentences (2.8%), on patterns it never saw. The fixed patterns are not counted in these numbers. All results are in
[`backend/ml/REPORT.md`](backend/ml/REPORT.md).

Compressed to 352 MB, the model uses about 0.5 GB of memory and 0.1 seconds per sentence on a laptop.

To train it yourself, open `backend/ml/train.ipynb` in Google Colab with a T4 GPU and choose Run all.

Fixed text patterns run next to the model, and the page shows which of the two found something. The cost has no AI
in it: the real rate is the internal rate of return, found by bisection. The legal limits come from the regulation
[SEOJK 19/SEOJK.06/2025](https://ojk.go.id/id/regulasi/Pages/SEOJK-19-SEOJK06-2025-Penyelenggaraan-LPBBTI.aspx).

## Privacy

For the scam check, the text goes to LoanSniff's own server and to no other company. Phone numbers, e-mail addresses,
links and long numbers are replaced in the browser first; names are not. The server does not write texts to a file
or a log. It keeps recent answers in memory under a fingerprint of the text. The cost is calculated in the browser.

## Limits

- It can miss a scam, and it can suspect an honest message.
- It cannot tell whether a lender is licensed. In Indonesia, ask OJK on 157.
- The cost covers only what the offer mentions, and assumes equal instalments.
- The legal limits do not cover pay-later loans from banks and finance companies.
- It is an educational tool, not financial or legal advice.

## Run it

The project has two parts: `frontend` is the page (React, hosted on Vercel) and `backend` is the API with the model
(Docker, on a server).

On your own computer, with Node.js 20.19 or newer:

```bash
node backend/server.mjs                             # the API on http://localhost:8080
cd frontend && npm install && npm run dev           # the page on http://localhost:5173
```

Without the model, the page says that the AI check is not available and uses the fixed patterns. The model (352 MB) is
too large for GitHub: unpack the zip that the training makes into `backend`, which fills `backend/model`. Then
`docker compose up -d --build` in `backend` starts the API together with the model.

**Online.** The page and the API have to know each other's address:

| Where | Setting | Example |
| --- | --- | --- |
| Vercel, with root directory `frontend` | `VITE_API_URL` | `https://api.example.com` |
| Server, in `backend/.env` | `ALLOWED_ORIGINS` | `https://loansniff.vercel.app` |

On the server, `DOMAIN=api.example.com docker compose --profile https up -d --build` starts everything with a
certificate. `backend/vps.sh` does the same next to another application of mine that already uses ports 80 and 443.

**Tests:** `npm test` in `frontend` and in `backend`, and `python backend/ml/test_serve.py` (needs numpy).

## Code

| File | What it does |
| --- | --- |
| `frontend/src/App.jsx`, `components/` | The page |
| `frontend/src/lib/check.js` | Hides numbers, asks the model, puts the findings together |
| `frontend/src/lib/traps.js` | Fixed patterns |
| `frontend/src/lib/finance.js`, `parse.js` | Calculations, and reading numbers from the text |
| `backend/server.mjs` | The API: only answers the page, passes questions on to the model, with a limit per visitor |
| `backend/ml/serve.py` | The model service, which is not reachable from the internet |
| `backend/ml/train.py`, `make_data.py`, `data/` | Training and its data |

## Made with

React and Vite, with the fonts Urbanist and Space Mono (SIL Open Font License); Node.js; Python with PyTorch, Transformers, ONNX Runtime and Tokenizers. Claude
Code (Anthropic) was the coding assistant for the code, the tests, the texts and the synthetic training data.
