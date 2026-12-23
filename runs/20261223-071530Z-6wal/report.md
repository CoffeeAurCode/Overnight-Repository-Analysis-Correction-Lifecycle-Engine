# O.R.A.C.L.E morning report: `CoffeeAurCode/bolna`

Run `20261223-071530Z-6wal` · 2026-12-23T07:15:30.356Z → 2026-12-23T07:48:52.952Z (33 min 23 s, of which 54 s paused) · stopped because a STOP file was created

## At a glance

| | |
|---|---|
| ✅ Verified fixes (PR open, all checks passed) | **2** |
| ❌ Failed or rejected repairs | **0** |
| ⚠️ Needs human review | **0** |
| ⏳ Not reached | **0** |
| ⏭️ Deferred as out of bounds | **141** |
| 🔁 Already has an open pull request | **0** |
| Baseline baseline-1 | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · pinned 2026-12-23T07:28:51.771Z · 143 open issues · analysis `49ab70de-5ac1-47a4-8ffd-465587292a8d` |
| Tests at baseline-1 | 3417 tests × 2 runs, 10 known failing |
| PRs opened in | `CoffeeAurCode/bolna` |

## Pauses

The run stopped and went on from the same point. This time does not count as working time.

| Stopped | Resumed | Away for | Why | In the middle of |
|---|---|---|---|---|
| 2026-12-23T07:31:20.362Z | 2026-12-23T07:31:37.219Z | 17 s | paused by a person | bolna/helpers/ssl_context.py: running your tests on the fix (71%) |
| 2026-12-23T07:36:04.008Z | 2026-12-23T07:36:41.201Z | 37 s | crash or hard stop | bolna/input_handlers/dtmf.py: Tirion was writing the fix (read 1 file, made 0 edits, was in the middle of another edit) |

## 1. Verified fixes

### python:S4830: Enable server certificate validation on this SSL/TLS connection.

- **Where:** `bolna/helpers/ssl_context.py:15` · [issue `AaKXAErefV6pZh3an91c`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91c)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/55 (opened 2026-12-23T07:35:53Z, ready for review)
- **Change:** `bolna/helpers/ssl_context.py`, +0 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +0 −2 · SonarQube `a79c8e78` vs baseline `a297ebbf`: target 1→0, 0 new issues · Tirion success, 3 model requests, session `sess_e016b162ee0effd1`
- **Agent team:** Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the insecure SSL context configuration with secure defaults by setting hostname checking and certificate verification to required. The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.
- **Evidence folder:** `runs\20261223-071530Z-6wal\attempts\AaKXAErefV6pZh3an91c\a1`

### python:S7488: Replace this call to time.sleep() with an asynchronous sleep function.

- **Where:** `bolna/input_handlers/dtmf.py:66` · [issue `AaKXAEtpfV6pZh3an91e`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAEtpfV6pZh3an91e)
- **Pull request:** https://github.com/CoffeeAurCode/bolna/pull/56 (opened 2026-12-23T07:45:02Z, ready for review)
- **Change:** `bolna/input_handlers/dtmf.py`, +1 −2 · attempt 1 on claude-pro-sonnet (claude-sonnet-5-6)
- **Evidence:** tests 3417 run, 0 newly failing · diff +1 −2 · SonarQube `4536f789` vs baseline `a297ebbf`: target 1→0, 0 new issues · Tirion success, 4 model requests, continued after 1 pause(s), session `sess_c8d4979955e444c3`
- **Agent team:** Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the blocking time.sleep call with a non‑blocking await asyncio.sleep while preserving cancellation handling. The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.
- **Evidence folder:** `runs\20261223-071530Z-6wal\attempts\AaKXAEtpfV6pZh3an91e\a1`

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
| `python:S2757` | [`bolna/helpers/tts_audio_monitor.py:51`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKbME_h-VPDTCjK2tnJ) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/agent_manager/voicemail_handler.py:93`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKVWYXUr3C4QNlFweXB) | ranked below the run's repair budget of 2 |
| `python:S3984` | [`bolna/helpers/function_calling_helpers.py:285`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKZ967Mk8lVutkkzJN7) | ranked below the run's repair budget of 2 |
| `python:S1764` | [`bolna/agent_manager/interruption_manager.py:335`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKa-YRudff_oJVn1pMe) | ranked below the run's repair budget of 2 |
| `python:S5527` | [`bolna/helpers/ssl_context.py:12`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91d) | ranked below the run's repair budget of 2 |
| `python:S8508` | [`bolna/helpers/logger_config.py:7`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc0uEQoGrBC4rMH) | ranked below the run's repair budget of 2 |
| `python:S5632` | [`bolna/agent_manager/task_manager.py:2623`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLX) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/openai_synthesizer.py:310`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLo) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/openai_synthesizer.py:319`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLp) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/input_handlers/dtmf.py:67`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdiuEQoGrBC4rMR) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/kalpa_synthesizer.py:695`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhaSuEQoGrBC4rLv) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:192`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLj) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:415`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLk) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:463`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLl) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:472`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLm) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/navana_synthesizer.py:283`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbRuEQoGrBC4rLz) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/tts_response_cache.py:186`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc2uEQoGrBC4rMI) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:292`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLD) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:330`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLE) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLF) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:924`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLG) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/agent_types/graph_agent.py:396`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcnuEQoGrBC4rL6) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/freeswitch.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdouEQoGrBC4rMX) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/stream_synthesizer.py:446`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLu) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/base.py:170`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMb) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/base.py:186`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMc) | ranked below the run's repair budget of 2 |
| `python:S6890` | [`bolna/agent_manager/task_manager.py:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLW) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:421`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL4) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:903`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL5) | ranked below the run's repair budget of 2 |
| `python:S6890` | [`bolna/helpers/utils.py:589`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL_) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/maya_synthesizer.py:253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbsuEQoGrBC4rL1) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:177`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMT) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:537`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMW) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/llms/openai_llm.py:182`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMN) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/llms/openai_llm.py:815`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMO) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/soniox_transcriber.py:609`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXwuEQoGrBC4rLI) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/sarvam_synthesizer.py:203`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbOuEQoGrBC4rLy) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/soniox_synthesizer.py:295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcEuEQoGrBC4rL2) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3739`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLY) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3810`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLZ) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:7362`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLa) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8655`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLc) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLb) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9138`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLd) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9675`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLe) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10193`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLg) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLh) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLf) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/lid/soniox.py:95`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMd) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/soniox.py:147`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMe) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/soniox.py:167`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMf) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL7) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL8) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL9) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/utils.py:394`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL-) | ranked below the run's repair budget of 2 |
| `python:S7493` | [`bolna/helpers/utils.py:622`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMA) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/helpers/utils.py:1253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMB) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/helpers/utils.py:1261`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMC) | ranked below the run's repair budget of 2 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:88`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMJ) | ranked below the run's repair budget of 2 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:112`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMK) | ranked below the run's repair budget of 2 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rML) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/cartesia_synthesizer.py:209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcZuEQoGrBC4rL3) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:320`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLS) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:351`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLT) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:551`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLU) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:636`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLV) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:327`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLN) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:360`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLO) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:601`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLP) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:631`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLQ) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLR) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/openai_transcriber.py:581`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX6uEQoGrBC4rLL) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/input_handlers/telephony_providers/sip_trunk.py:313`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdEuEQoGrBC4rMQ) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/smallest_synthesizer.py:102`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZxuEQoGrBC4rLn) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:265`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK7) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:387`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK8) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/sarvam.py:108`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMY) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/lid/sarvam.py:158`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMa) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/lid/sarvam.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMZ) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:110`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK_) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:433`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLA) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:478`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLB) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/smallest_transcriber.py:395`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXmuEQoGrBC4rLC) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/elevenlabs_transcriber.py:312`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXzuEQoGrBC4rLJ) | ranked below the run's repair budget of 2 |
| `python:S1763` | [`bolna/synthesizer/stream_synthesizer.py:90`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLs) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/gladia_transcriber.py:444`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX3uEQoGrBC4rLK) | ranked below the run's repair budget of 2 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:227`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMU) | ranked below the run's repair budget of 2 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:254`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMV) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/gemini_transcriber.py:424`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX8uEQoGrBC4rLM) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/rime_synthesizer.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbquEQoGrBC4rL0) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/pixa_transcriber.py:480`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXtuEQoGrBC4rLH) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:152`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLw) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:259`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLx) | ranked below the run's repair budget of 2 |
| `python:S7484` | [`bolna/synthesizer/stream_synthesizer.py:404`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLt) | ranked below the run's repair budget of 2 |
| `python:S7502` | [`bolna/input_handlers/telephony.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdjuEQoGrBC4rMS) | ranked below the run's repair budget of 2 |
| `pythonbugs:S2583` | [`bolna/llms/routing_stream.py:163`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc6uEQoGrBC4rMM) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/transcriber/google_transcriber.py:510`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXLuEQoGrBC4rK9) | ranked below the run's repair budget of 2 |
| `python:S1244` | [`bolna/transcriber/azure_transcriber.py:77`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK-) | ranked below the run's repair budget of 2 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:355`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMG) | ranked below the run's repair budget of 2 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMD) | ranked below the run's repair budget of 2 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rME) | ranked below the run's repair budget of 2 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMF) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:166`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLq) | ranked below the run's repair budget of 2 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:436`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLr) | ranked below the run's repair budget of 2 |
| `python:S1143` | [`bolna/agent_manager/task_manager.py:10728`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLi) | ranked below the run's repair budget of 2 |
| `python:S8786` | [`bolna/llms/schema_forced_tool_call.py:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdAuEQoGrBC4rMP) | ranked below the run's repair budget of 2 |
| `pythonsecurity:S5131` | [`local_setup/telephony_server/plivo_api_server.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheguEQoGrBC4rMz) | ranked below the run's repair budget of 2 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:21`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM8) | ranked below the run's repair budget of 2 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM9) | ranked below the run's repair budget of 2 |
| `githubactions:S7637` | [`.github/workflows/publish.yml:70`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM6) | ranked below the run's repair budget of 2 |
| `docker:S6471` | [`local_setup/dockerfiles/bolna_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMq) | ranked below the run's repair budget of 2 |
| `docker:S6471` | [`local_setup/dockerfiles/plivo_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMl) | ranked below the run's repair budget of 2 |
| `docker:S6471` | [`local_setup/dockerfiles/twilio_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMg) | ranked below the run's repair budget of 2 |
| `githubactions:S8544` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM_) | ranked below the run's repair budget of 2 |
| `githubactions:S8541` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM-) | ranked below the run's repair budget of 2 |
| `githubactions:S8541` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM4) | ranked below the run's repair budget of 2 |
| `githubactions:S8544` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM5) | ranked below the run's repair budget of 2 |
| `githubactions:S8541` | [`.github/workflows/security.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM7) | ranked below the run's repair budget of 2 |
| `githubactions:S8541` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM0) | ranked below the run's repair budget of 2 |
| `githubactions:S8544` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM1) | ranked below the run's repair budget of 2 |
| `githubactions:S8541` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM2) | ranked below the run's repair budget of 2 |
| `githubactions:S8544` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM3) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMr) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMs) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMt) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMu) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMv) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMw) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMx) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMy) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMm) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMn) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMo) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMp) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMh) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMi) | ranked below the run's repair budget of 2 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMj) | ranked below the run's repair budget of 2 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMk) | ranked below the run's repair budget of 2 |

### Already has a pull request

These were not repaired again: a pull request for them is still open, waiting for a person.

_None._


## Model usage

| Tier | Model requests | Repair runs | Status at the end |
|---|---|---|---|
| claude-pro-sonnet | 7 | 2 | available |
| claude-pro-haiku | 0 | 0 | available |

## Run metrics

2 repair attempts · waited 3.8 min in 1 waits (pacing and model limits) · 1 heartbeats · 181 events.

| Tier | Tirion runs | Model requests | Input tokens | Cached input | Output tokens | Limit hits |
|---|---|---|---|---|---|---|
| claude-pro-sonnet | 1 | 4 | 112,035 | 82,220 | 1,031 | 0 |

| Step | Runs | Total time | Longest | Failed |
|---|---|---|---|---|
| verify | 2 | 6.8 min | 5.0 min | 0 |
| baseline-scan | 1 | 6.6 min | 6.6 min | 0 |
| baseline-tests | 1 | 4.9 min | 4.9 min | 0 |
| tests | 2 | 4.7 min | 2.6 min | 0 |
| verify-baseline | 1 | 1.7 min | 1.7 min | 0 |
| repair | 2 | 0.9 min | 0.5 min | 0 |
| review | 2 | 0.3 min | 0.2 min | 0 |
| pr | 2 | 0.2 min | 0.1 min | 0 |
| push | 2 | 0.1 min | 0.1 min | 0 |
| triage | 2 | 0.1 min | 0.1 min | 0 |
| sonar-main-branch | 1 | 0.0 min | 0.0 min | 0 |
| worktree | 2 | 0.0 min | 0.0 min | 0 |
| baseline | 1 | 0.0 min | 0.0 min | 0 |
| verify-project | 1 | 0.0 min | 0.0 min | 0 |
| diff | 2 | 0.0 min | 0.0 min | 0 |
| prioritise | 1 | 0.0 min | 0.0 min | 0 |
| baseline-worktree | 1 | 0.0 min | 0.0 min | 0 |
| issues | 1 | 0.0 min | 0.0 min | 0 |
| commit | 2 | 0.0 min | 0.0 min | 0 |
| plan | 2 | 0.0 min | 0.0 min | 0 |
| scope | 2 | 0.0 min | 0.0 min | 0 |
| decision | 2 | 0.0 min | 0.0 min | 0 |
| clone | 1 | 0.0 min | 0.0 min | 0 |

## Evidence and integrity

- **Evidence log:** `runs\20261223-071530Z-6wal\events.jsonl`: 181 events, hash chain **intact**
- **First and last event:** 2026-12-23T07:15:30.741Z → 2026-12-23T07:48:52.955Z (33 min 22 s of continuous logging)
- **Longest silence between two events:** 5 min 0 s (after event 13)
- **Head hash:** `9b83abae26023d00dfd4c4f1ae666accb323eca630af177584d9ec15f32f7e62`
- **Writers:** 3 process(es); resumed at 2026-12-23T07:31:37.219Z, 2026-12-23T07:36:41.200Z
- **Check it yourself:** `oracle verify-log <run folder>` recomputes every hash. Timestamps that O.R.A.C.L.E cannot forge are in SonarQube (analysis dates per analysis id above) and GitHub (PR creation times).

<sub>Generated 2026-12-23T07:48:52.965Z by O.R.A.C.L.E. Verification is independent of the repair agent: tests, diff checks and SonarQube decide.</sub>