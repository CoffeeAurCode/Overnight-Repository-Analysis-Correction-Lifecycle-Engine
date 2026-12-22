# O.R.A.C.L.E morning report: `CoffeeAurCode/bolna`

Run `20261221-184612Z-leo9` · 2026-12-21T18:46:12.271Z → 2026-12-22T01:46:12.295Z (7 h 00 min) · stopped because the run's time limit was reached

## At a glance

| | |
|---|---|
| ✅ Verified fixes (PR open, all checks passed) | **20** |
| ❌ Failed or rejected repairs | **0** |
| ⚠️ Needs human review | **0** |
| ⏳ Not reached | **0** |
| ⏭️ Deferred as out of bounds | **123** |
| Baseline baseline-1 | `e1f2a5739511` "oracle-test: inject test bug 1 for O.R.A.C.L.E testing" · pinned 2026-12-21T19:00:50.814Z · 137 open issues · analysis `a8215d49-2da2-4485-a665-dbea583c6e4c` |
| Tests at baseline-1 | 3417 tests × 2 runs, 10 known failing |
| Baseline baseline-2 | `abd312e6f239` "oracle-test: inject test bug 2 for O.R.A.C.L.E testing" · pinned 2026-12-21T20:37:45.071Z · 139 open issues (2 new) · analysis `840fda5c-688e-4d35-a048-123232b4cf3c` |
| Tests at baseline-2 | 3417 tests × 2 runs, 10 known failing |
| Baseline baseline-3 | `bce666d23561` "oracle-test: inject test bug 3 for O.R.A.C.L.E testing" · pinned 2026-12-21T21:38:29.256Z · 140 open issues (1 new) · analysis `27471e9e-4e54-403d-8ad3-c964fad8850c` |
| Tests at baseline-3 | 3417 tests × 2 runs, 10 known failing (1 flaky) |
| Baseline baseline-4 | `1acb96b4e475` "oracle-test: inject test bug 4 for O.R.A.C.L.E testing" · pinned 2026-12-21T22:38:46.006Z · 141 open issues (1 new) · analysis `87ce892e-ddc8-4677-a094-85ee12cc2d8a` |
| Tests at baseline-4 | 3417 tests × 2 runs, 10 known failing (1 flaky) |
| Baseline baseline-5 | `ede3aa51e5c3` "oracle-test: inject test bug 5 for O.R.A.C.L.E testing" · pinned 2026-12-21T23:41:37.007Z · 142 open issues (1 new) · analysis `468690b3-305f-4116-9da5-f1f89966cc73` |
| Tests at baseline-5 | 3417 tests × 2 runs, 10 known failing (1 flaky) |
| Baseline baseline-6 | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · pinned 2026-12-22T00:41:04.917Z · 143 open issues (1 new) · analysis `c189ab37-2a77-4671-b0d5-f51b7929cce5` |
| Tests at baseline-6 | 3417 tests × 2 runs, 10 known failing |
| PRs opened in | `CoffeeAurCode/bolna` |

## 1. Verified fixes

### python:S3984: Raise this exception or remove this useless statement.

- **Where:** `bolna/helpers/function_calling_helpers.py:285` · [issue `AaKZ967Mk8lVutkkzJN7`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKZ967Mk8lVutkkzJN7)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/1 (opened 2026-12-21T19:08:50Z, ready for review)
- **Change:** `bolna/helpers/function_calling_helpers.py`, +1 −1 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −1 · SonarQube `0ec7a36e` vs baseline `fe5486fa`: target 1→0, 0 new issues · Tirion success, 7 model requests, session `sess_8f276b54092c8a83`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKZ967Mk8lVutkkzJN7/a1`

### python:S8508: Replace this mutable value with an immutable default to avoid shared state.

- **Where:** `bolna/helpers/logger_config.py:7` · [issue `AaKMwhc0uEQoGrBC4rMH`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc0uEQoGrBC4rMH)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/2 (opened 2026-12-21T19:16:05Z, ready for review)
- **Change:** `bolna/helpers/logger_config.py`, +3 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +3 −2 · SonarQube `2ab76bc4` vs baseline `fe5486fa`: target 1→0, 0 new issues · Tirion success, 5 model requests, session `sess_4a162d07a402accd`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhc0uEQoGrBC4rMH/a1`

### python:S5632: Change this code so that it raises an object deriving from BaseException.

- **Where:** `bolna/agent_manager/task_manager.py:2623` · [issue `AaKMwhZUuEQoGrBC4rLX`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLX)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/3 (opened 2026-12-21T19:26:19Z, ready for review)
- **Change:** `bolna/agent_manager/task_manager.py`, +1 −1 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −1 · SonarQube `d4518b91` vs baseline `fe5486fa`: target 1→0, 0 new issues · Tirion success, 3 model requests, session `sess_66e75ef937a24be1`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZUuEQoGrBC4rLX/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/openai_synthesizer.py:310` · [issue `AaKMwhZzuEQoGrBC4rLo`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLo)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/4 (opened 2026-12-21T19:37:49Z, ready for review)
- **Change:** `bolna/synthesizer/openai_synthesizer.py`, +17 −15 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +17 −15 · SonarQube `3cec94e7` vs baseline `fe5486fa`: target 2→1, 0 new issues · Tirion success, 8 model requests, session `sess_76d40e1c934aec2f`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZzuEQoGrBC4rLo/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/openai_synthesizer.py:319` · [issue `AaKMwhZzuEQoGrBC4rLp`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLp)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/5 (opened 2026-12-21T19:50:11Z, ready for review)
- **Change:** `bolna/synthesizer/openai_synthesizer.py`, +12 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +12 −2 · SonarQube `1336245c` vs baseline `fe5486fa`: target 2→1, 0 new issues · Tirion success, 6 model requests, session `sess_fa99ddc30cbea209`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZzuEQoGrBC4rLp/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/input_handlers/dtmf.py:66` · [issue `AaKMwhdiuEQoGrBC4rMR`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdiuEQoGrBC4rMR)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/6 (opened 2026-12-21T19:58:40Z, ready for review)
- **Change:** `bolna/input_handlers/dtmf.py`, +1 −4 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −4 · SonarQube `8e084393` vs baseline `fe5486fa`: target 1→0, 0 new issues · Tirion success, 4 model requests, session `sess_d4f096b03bbdb52b`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhdiuEQoGrBC4rMR/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/kalpa_synthesizer.py:695` · [issue `AaKMwhaSuEQoGrBC4rLv`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhaSuEQoGrBC4rLv)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/7 (opened 2026-12-21T20:11:56Z, ready for review)
- **Change:** `bolna/synthesizer/kalpa_synthesizer.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `b9983590` vs baseline `fe5486fa`: target 1→0, 0 new issues · Tirion success, 4 model requests, session `sess_fadd315549e0b3e6`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhaSuEQoGrBC4rLv/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/synthesizer_pool.py:192` · [issue `AaKMwhZvuEQoGrBC4rLj`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLj)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/8 (opened 2026-12-21T20:22:29Z, ready for review)
- **Change:** `bolna/synthesizer/synthesizer_pool.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `ab197093` vs baseline `fe5486fa`: target 4→3, 0 new issues · Tirion success, 4 model requests, session `sess_bc3b5204ed6f104f`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZvuEQoGrBC4rLj/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/synthesizer_pool.py:415` · [issue `AaKMwhZvuEQoGrBC4rLk`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLk)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/11 (opened 2026-12-21T21:06:25Z, ready for review)
- **Change:** `bolna/synthesizer/synthesizer_pool.py`, +6 −2 · attempt 1 on claude-pro-sonnet
- **Evidence:** tests 3417 run, 0 newly failing · diff +6 −2 · SonarQube `4fecdb43` vs baseline `17c65ccb`: target 4→3, 0 new issues · Tirion permission_denied, 3 model requests, session `sess_529db2e67fb0f635`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZvuEQoGrBC4rLk/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/synthesizer_pool.py:463` · [issue `AaKMwhZvuEQoGrBC4rLl`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLl)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/12 (opened 2026-12-21T21:17:07Z, ready for review)
- **Change:** `bolna/synthesizer/synthesizer_pool.py`, +4 −4 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +4 −4 · SonarQube `edc8ec69` vs baseline `17c65ccb`: target 4→3, 0 new issues · Tirion success, 5 model requests, session `sess_b42d6a10ea021a67`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZvuEQoGrBC4rLl/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/synthesizer_pool.py:472` · [issue `AaKMwhZvuEQoGrBC4rLm`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLm)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/13 (opened 2026-12-21T21:27:34Z, ready for review)
- **Change:** `bolna/synthesizer/synthesizer_pool.py`, +4 −4 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +4 −4 · SonarQube `386cda1b` vs baseline `17c65ccb`: target 4→3, 0 new issues · Tirion success, 4 model requests, session `sess_85eb2dd27c483b81`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhZvuEQoGrBC4rLm/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/navana_synthesizer.py:283` · [issue `AaKMwhbRuEQoGrBC4rLz`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbRuEQoGrBC4rLz)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/15 (opened 2026-12-21T21:54:19Z, ready for review)
- **Change:** `bolna/synthesizer/navana_synthesizer.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `9df4c61e` vs baseline `3749628e`: target 1→0, 0 new issues · Tirion success, 6 model requests, session `sess_b2ff0dd1e9d04cec`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhbRuEQoGrBC4rLz/a1`

### python:S7493: Use an asynchronous file API instead of synchronous open() in this async function.

- **Where:** `bolna/helpers/tts_response_cache.py:186` · [issue `AaKMwhc2uEQoGrBC4rMI`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc2uEQoGrBC4rMI)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/16 (opened 2026-12-21T22:03:51Z, ready for review)
- **Change:** `bolna/helpers/tts_response_cache.py`, +4 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +4 −2 · SonarQube `c7fbefaa` vs baseline `3749628e`: target 1→0, 0 new issues · Tirion success, 4 model requests, session `sess_18763380107978bd`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhc2uEQoGrBC4rMI/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/transcriber/transcriber_pool.py:292` · [issue `AaKMwhXquEQoGrBC4rLD`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLD)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/17 (opened 2026-12-21T22:14:23Z, ready for review)
- **Change:** `bolna/transcriber/transcriber_pool.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `9dbc5dba` vs baseline `3749628e`: target 4→3, 0 new issues · Tirion success, 3 model requests, session `sess_96972e2ad989b596`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhXquEQoGrBC4rLD/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/transcriber/transcriber_pool.py:330` · [issue `AaKMwhXquEQoGrBC4rLE`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLE)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/18 (opened 2026-12-21T22:24:55Z, ready for review)
- **Change:** `bolna/transcriber/transcriber_pool.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `fac56f94` vs baseline `3749628e`: target 4→3, 0 new issues · Tirion success, 3 model requests, session `sess_3501d929d24fe0fb`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhXquEQoGrBC4rLE/a1`

### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/transcriber/transcriber_pool.py:367` · [issue `AaKMwhXquEQoGrBC4rLF`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLF)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/20 (opened 2026-12-21T22:53:26Z, ready for review)
- **Change:** `bolna/transcriber/transcriber_pool.py`, +1 −0 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −0 · SonarQube `613468cc` vs baseline `fdca82bf`: target 4→3, 0 new issues · Tirion success, 3 model requests, session `sess_a554ed10d9d89d62`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKMwhXquEQoGrBC4rLF/a1`

### python:S4830: Enable server certificate validation on this SSL/TLS connection.

- **Where:** `bolna/helpers/ssl_context.py:15` · [issue `AaKXAErefV6pZh3an91c`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91c)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/9 (opened 2026-12-21T20:45:11Z, ready for review)
- **Change:** `bolna/helpers/ssl_context.py`, +0 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +0 −2 · SonarQube `b8d5feb3` vs baseline `17c65ccb`: target 1→0, 0 new issues · Tirion success, 3 model requests, session `sess_f792298c8f73d9fa`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKXAErefV6pZh3an91c/a1`

### python:S5527: Enable server hostname verification on this SSL/TLS connection.

- **Where:** `bolna/helpers/ssl_context.py:12` · [issue `AaKXAErefV6pZh3an91d`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91d)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/10 (opened 2026-12-21T20:55:40Z, ready for review)
- **Change:** `bolna/helpers/ssl_context.py`, +0 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +0 −2 · SonarQube `52c193ab` vs baseline `17c65ccb`: target 1→0, 0 new issues · Tirion success, 3 model requests, session `sess_49043bc3cb5d2c0c`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKXAErefV6pZh3an91d/a1`

### python:S7502: Save this task in a variable to prevent premature garbage collection.

- **Where:** `bolna/agent_manager/voicemail_handler.py:93` · [issue `AaKVWYXUr3C4QNlFweXB`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKVWYXUr3C4QNlFweXB)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/14 (opened 2026-12-21T21:43:21Z, ready for review)
- **Change:** `bolna/agent_manager/voicemail_handler.py`, +4 −1 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +4 −1 · SonarQube `03c982cf` vs baseline `3749628e`: target 1→0, 0 new issues · Tirion success, 5 model requests, session `sess_4db786e5746c6e0a`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKVWYXUr3C4QNlFweXB/a1`

### python:S7488: Replace this call to time.sleep() with an asynchronous sleep function.

- **Where:** `bolna/input_handlers/dtmf.py:66` · [issue `AaKXAEtpfV6pZh3an91e`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAEtpfV6pZh3an91e)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/19 (opened 2026-12-21T22:43:26Z, ready for review)
- **Change:** `bolna/input_handlers/dtmf.py`, +1 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-5)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −2 · SonarQube `bc7bdc17` vs baseline `fdca82bf`: target 1→0, 0 new issues · Tirion success, 7 model requests, session `sess_ebc9be53eba63926`
- **Evidence folder:** `runs/20261221-184612Z-leo9/attempts/AaKXAEtpfV6pZh3an91e/a1`

## 2. Failed or rejected repairs

_None this run._

## 3. Unresolved work

### Needs human review

_None._


### Not reached

_None._


### Deferred as out of bounds

| Rule | Where | Why deferred |
|---|---|---|
| `text:S8565` | [`pyproject.toml`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhe8uEQoGrBC4rNA) | the issue is on the whole file (no line range), too broad for a bounded repair |
| `python:S5863` | [`tests/test_simple_agent_language_directive.py:36`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhUmuEQoGrBC4rK5) | the issue is in test code, which repairs may not modify |
| `python:S5863` | [`tests/test_s2s_providers.py:139`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWQuEQoGrBC4rK6) | the issue is in test code, which repairs may not modify |
| `python:S2757` | [`bolna/helpers/tts_audio_monitor.py:51`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKbME_h-VPDTCjK2tnJ) | ranked below the run's repair budget of 20 |
| `python:S1764` | [`bolna/agent_manager/interruption_manager.py:335`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKa-YRudff_oJVn1pMe) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:924`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLG) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/agent_types/graph_agent.py:396`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcnuEQoGrBC4rL6) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/freeswitch.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdouEQoGrBC4rMX) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/stream_synthesizer.py:446`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLu) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/base.py:170`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMb) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/base.py:186`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMc) | ranked below the run's repair budget of 20 |
| `python:S6890` | [`bolna/agent_manager/task_manager.py:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLW) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:421`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL4) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:903`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL5) | ranked below the run's repair budget of 20 |
| `python:S6890` | [`bolna/helpers/utils.py:589`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL_) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/maya_synthesizer.py:253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbsuEQoGrBC4rL1) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:177`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMT) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:537`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMW) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/llms/openai_llm.py:182`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMN) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/llms/openai_llm.py:815`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMO) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/soniox_transcriber.py:609`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXwuEQoGrBC4rLI) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/sarvam_synthesizer.py:203`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbOuEQoGrBC4rLy) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/soniox_synthesizer.py:295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcEuEQoGrBC4rL2) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3739`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLY) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3810`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLZ) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:7362`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLa) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8655`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLc) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLb) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9138`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLd) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9675`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLe) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10193`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLg) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLh) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLf) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/lid/soniox.py:95`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMd) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/soniox.py:147`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMe) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/soniox.py:167`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMf) | ranked below the run's repair budget of 20 |
| `python:S7493` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL7) | ranked below the run's repair budget of 20 |
| `python:S7493` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL8) | ranked below the run's repair budget of 20 |
| `python:S7493` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL9) | ranked below the run's repair budget of 20 |
| `python:S7493` | [`bolna/helpers/utils.py:394`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL-) | ranked below the run's repair budget of 20 |
| `python:S7493` | [`bolna/helpers/utils.py:622`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMA) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/helpers/utils.py:1253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMB) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/helpers/utils.py:1261`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMC) | ranked below the run's repair budget of 20 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:88`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMJ) | ranked below the run's repair budget of 20 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:112`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMK) | ranked below the run's repair budget of 20 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rML) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/cartesia_synthesizer.py:209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcZuEQoGrBC4rL3) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:320`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLS) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:351`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLT) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:551`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLU) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:636`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLV) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:327`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLN) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:360`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLO) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:601`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLP) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:631`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLQ) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLR) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/openai_transcriber.py:581`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX6uEQoGrBC4rLL) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/input_handlers/telephony_providers/sip_trunk.py:313`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdEuEQoGrBC4rMQ) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/smallest_synthesizer.py:102`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZxuEQoGrBC4rLn) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:265`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK7) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:387`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK8) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/sarvam.py:108`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMY) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/lid/sarvam.py:158`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMa) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/lid/sarvam.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMZ) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:110`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK_) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:433`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLA) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:478`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLB) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/smallest_transcriber.py:395`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXmuEQoGrBC4rLC) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/elevenlabs_transcriber.py:312`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXzuEQoGrBC4rLJ) | ranked below the run's repair budget of 20 |
| `python:S1763` | [`bolna/synthesizer/stream_synthesizer.py:90`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLs) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/gladia_transcriber.py:444`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX3uEQoGrBC4rLK) | ranked below the run's repair budget of 20 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:227`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMU) | ranked below the run's repair budget of 20 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:254`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMV) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/gemini_transcriber.py:424`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX8uEQoGrBC4rLM) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/rime_synthesizer.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbquEQoGrBC4rL0) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/pixa_transcriber.py:480`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXtuEQoGrBC4rLH) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:152`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLw) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:259`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLx) | ranked below the run's repair budget of 20 |
| `python:S7484` | [`bolna/synthesizer/stream_synthesizer.py:404`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLt) | ranked below the run's repair budget of 20 |
| `python:S7502` | [`bolna/input_handlers/telephony.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdjuEQoGrBC4rMS) | ranked below the run's repair budget of 20 |
| `pythonbugs:S2583` | [`bolna/llms/routing_stream.py:163`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc6uEQoGrBC4rMM) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/transcriber/google_transcriber.py:510`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXLuEQoGrBC4rK9) | ranked below the run's repair budget of 20 |
| `python:S1244` | [`bolna/transcriber/azure_transcriber.py:77`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK-) | ranked below the run's repair budget of 20 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:355`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMG) | ranked below the run's repair budget of 20 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMD) | ranked below the run's repair budget of 20 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rME) | ranked below the run's repair budget of 20 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMF) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:166`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLq) | ranked below the run's repair budget of 20 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:436`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLr) | ranked below the run's repair budget of 20 |
| `python:S1143` | [`bolna/agent_manager/task_manager.py:10728`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLi) | ranked below the run's repair budget of 20 |
| `python:S8786` | [`bolna/llms/schema_forced_tool_call.py:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdAuEQoGrBC4rMP) | ranked below the run's repair budget of 20 |
| `pythonsecurity:S5131` | [`local_setup/telephony_server/plivo_api_server.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheguEQoGrBC4rMz) | ranked below the run's repair budget of 20 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:21`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM8) | ranked below the run's repair budget of 20 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM9) | ranked below the run's repair budget of 20 |
| `githubactions:S7637` | [`.github/workflows/publish.yml:70`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM6) | ranked below the run's repair budget of 20 |
| `docker:S6471` | [`local_setup/dockerfiles/bolna_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMq) | ranked below the run's repair budget of 20 |
| `docker:S6471` | [`local_setup/dockerfiles/plivo_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMl) | ranked below the run's repair budget of 20 |
| `docker:S6471` | [`local_setup/dockerfiles/twilio_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMg) | ranked below the run's repair budget of 20 |
| `githubactions:S8544` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM_) | ranked below the run's repair budget of 20 |
| `githubactions:S8541` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM-) | ranked below the run's repair budget of 20 |
| `githubactions:S8541` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM4) | ranked below the run's repair budget of 20 |
| `githubactions:S8544` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM5) | ranked below the run's repair budget of 20 |
| `githubactions:S8541` | [`.github/workflows/security.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM7) | ranked below the run's repair budget of 20 |
| `githubactions:S8541` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM0) | ranked below the run's repair budget of 20 |
| `githubactions:S8544` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM1) | ranked below the run's repair budget of 20 |
| `githubactions:S8541` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM2) | ranked below the run's repair budget of 20 |
| `githubactions:S8544` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM3) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMr) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMs) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMt) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMu) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMv) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMw) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMx) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMy) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMm) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMn) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMo) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMp) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMh) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMi) | ranked below the run's repair budget of 20 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMj) | ranked below the run's repair budget of 20 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMk) | ranked below the run's repair budget of 20 |

## Model usage

| Tier | Model requests | Repair runs | Status at the end |
|---|---|---|---|
| claude-pro-sonnet | 90 | 20 | available |
| claude-pro-haiku | 0 | 0 | available |

## Run metrics

20 repair attempts · waited 235.3 min in 27 waits (pacing and model limits) · 34 heartbeats · 1024 events.

| Tier | Tirion runs | Model requests | Input tokens | Cached input | Output tokens | Limit hits |
|---|---|---|---|---|---|---|
| claude-pro-sonnet | 20 | 90 | 2,202,471 | 1,839,022 | 34,480 | 0 |

| Step | Runs | Total time | Longest | Failed |
|---|---|---|---|---|
| tests | 20 | 57.4 min | 4.3 min | 0 |
| verify | 20 | 47.4 min | 4.6 min | 0 |
| baseline-tests | 6 | 36.5 min | 8.4 min | 0 |
| repair | 20 | 13.6 min | 1.7 min | 0 |
| baseline-scan | 6 | 12.8 min | 3.3 min | 0 |
| verify-baseline | 6 | 11.8 min | 2.7 min | 0 |
| pr | 20 | 1.9 min | 0.1 min | 0 |
| push | 20 | 1.3 min | 0.2 min | 0 |
| worktree | 20 | 0.3 min | 0.0 min | 0 |
| diff | 20 | 0.1 min | 0.0 min | 0 |
| commit | 20 | 0.1 min | 0.0 min | 0 |
| baseline-worktree | 6 | 0.1 min | 0.0 min | 0 |
| baseline | 6 | 0.1 min | 0.0 min | 0 |
| sonar-main-branch | 6 | 0.0 min | 0.0 min | 0 |
| issues | 6 | 0.0 min | 0.0 min | 0 |
| verify-project | 6 | 0.0 min | 0.0 min | 0 |
| plan | 20 | 0.0 min | 0.0 min | 0 |
| scope | 20 | 0.0 min | 0.0 min | 0 |
| prioritise | 6 | 0.0 min | 0.0 min | 0 |
| decision | 20 | 0.0 min | 0.0 min | 0 |
| clone | 6 | 0.0 min | 0.0 min | 0 |

## Evidence and integrity

- **Evidence log:** `events.jsonl`: 1024 events, hash chain **intact**
- **First and last event:** 2026-12-21T18:46:13.082Z → 2026-12-22T01:46:12.297Z (6 h 59 min of continuous logging)
- **Longest silence between two events:** 8 min 26 s (after event 9)
- **Head hash:** `bef93ac97c2fb20cc97ecb8515f189693bb1b03bd832847948999f84e034d627`
- **Writers:** 1 process(es)
- **Check it yourself:** `oracle verify-log <run folder>` recomputes every hash. Timestamps that O.R.A.C.L.E cannot forge are in SonarQube (analysis dates per analysis id above) and GitHub (PR creation times).

<sub>Generated 2026-12-22T01:46:12.295Z by O.R.A.C.L.E. Verification is independent of the repair agent: tests, diff checks and SonarQube decide.</sub>