# O.R.A.C.L.E morning report: `CoffeeAurCode/bolna`

Run `20261221-050430Z-09jm` · 2026-12-21T05:04:30.327Z → 2026-12-21T07:50:51.209Z (2 h 46 min) · stopped because every queued issue was handled

## At a glance

| | |
|---|---|
| ✅ Verified fixes (PR open, all checks passed) | **0** |
| ❌ Failed or rejected repairs | **0** |
| ⚠️ Needs human review | **8** |
| ⏳ Not reached | **0** |
| ⏭️ Deferred as out of bounds | **131** |
| PRs opened in | `CoffeeAurCode/bolna` |

## 1. Verified fixes

_None this run._

## 2. Failed or rejected repairs

_None this run._

## 3. Unresolved work

### Needs human review

#### python:S5527: Enable server hostname verification on this SSL/TLS connection.

- **Where:** `bolna/helpers/ssl_context.py:12` · [issue `AaKXAErefV6pZh3an91d`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91d)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +0 −2 · Tirion success, 9 model requests, session `sess_86716fe891344eaa` · patch `runs/20261221-050430Z-09jm/attempts/AaKXAErefV6pZh3an91d/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +0 −2 · Tirion success, 12 model requests, session `sess_cf5944f6dd71797e` · patch `runs/20261221-050430Z-09jm/attempts/AaKXAErefV6pZh3an91d/a2/repair.patch`

#### python:S4830: Enable server certificate validation on this SSL/TLS connection.

- **Where:** `bolna/helpers/ssl_context.py:15` · [issue `AaKXAErefV6pZh3an91c`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91c)
- **Why a person is needed:** the repair needed an action outside its permissions and was stopped: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching Permission
- **Attempt 1** (claude-pro-sonnet): escalate: the repair needed an action outside its permissions and was stopped: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching Permission · diff +0 −2 · Tirion permission_denied, 9 model requests, session `sess_1bbb475cdcbc66e8` · patch `runs/20261221-050430Z-09jm/attempts/AaKXAErefV6pZh3an91c/a1/repair.patch`

#### python:S8508: Replace this mutable value with an immutable default to avoid shared state.

- **Where:** `bolna/helpers/logger_config.py:7` · [issue `AaKMwhc0uEQoGrBC4rMH`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc0uEQoGrBC4rMH)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +4 −4 · Tirion success, 3 model requests, session `sess_436b9c71e0de2a52` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhc0uEQoGrBC4rMH/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +4 −5 · Tirion success, 4 model requests, session `sess_64115e6a7e36d3bf` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhc0uEQoGrBC4rMH/a2/repair.patch`

#### python:S5632: Change this code so that it raises an object deriving from BaseException.

- **Where:** `bolna/agent_manager/task_manager.py:2623` · [issue `AaKMwhZUuEQoGrBC4rLX`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLX)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −1 · Tirion success, 7 model requests, session `sess_330ade4f09899c8d` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZUuEQoGrBC4rLX/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −1 · Tirion success, 4 model requests, session `sess_11eac3d2e8b34263` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZUuEQoGrBC4rLX/a2/repair.patch`

#### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/openai_synthesizer.py:310` · [issue `AaKMwhZzuEQoGrBC4rLo`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLo)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +7 −7 · Tirion success, 5 model requests, session `sess_a9447952504e7d3d` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZzuEQoGrBC4rLo/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +18 −12 · Tirion success, 5 model requests, session `sess_b5d86a059ac69445` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZzuEQoGrBC4rLo/a2/repair.patch`

#### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/synthesizer/openai_synthesizer.py:319` · [issue `AaKMwhZzuEQoGrBC4rLp`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLp)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +5 −0 · Tirion success, 5 model requests, session `sess_057604e5b8215f95` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZzuEQoGrBC4rLp/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +9 −2 · Tirion success, 5 model requests, session `sess_876337918776e372` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhZzuEQoGrBC4rLp/a2/repair.patch`

#### python:S7488: Replace this call to time.sleep() with an asynchronous sleep function.

- **Where:** `bolna/input_handlers/dtmf.py:66` · [issue `AaKXAEtpfV6pZh3an91e`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAEtpfV6pZh3an91e)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −2 · Tirion success, 4 model requests, session `sess_eb79d843317900d1` · patch `runs/20261221-050430Z-09jm/attempts/AaKXAEtpfV6pZh3an91e/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −2 · Tirion success, 6 model requests, session `sess_32bba86e1ef549e2` · patch `runs/20261221-050430Z-09jm/attempts/AaKXAEtpfV6pZh3an91e/a2/repair.patch`

#### python:S7497: Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code.

- **Where:** `bolna/input_handlers/dtmf.py:67` · [issue `AaKMwhdiuEQoGrBC4rMR`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdiuEQoGrBC4rMR)
- **Why a person is needed:** repeated infrastructure errors while repairing (see the evidence log)
- **Attempt 1** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −5 · Tirion success, 6 model requests, session `sess_659698db14eba7dd` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhdiuEQoGrBC4rMR/a1/repair.patch`
- **Attempt 2** (claude-pro-sonnet, not counted): error at step branch-scan: SonarQube qualitygates/project_status answered 403 : {"errors":[{"msg":"Organization is not allowed to access data from non main branches."}]} · tests 3417 run, 0 newly failing · diff +1 −5 · Tirion success, 7 model requests, session `sess_e2d5f5f1c86e65bb` · patch `runs/20261221-050430Z-09jm/attempts/AaKMwhdiuEQoGrBC4rMR/a2/repair.patch`


### Not reached

_None._


### Deferred as out of bounds

| Rule | Where | Why deferred |
|---|---|---|
| `text:S8565` | [`pyproject.toml`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhe8uEQoGrBC4rNA) | the issue is on the whole file (no line range), too broad for a bounded repair |
| `python:S5863` | [`tests/test_simple_agent_language_directive.py:36`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhUmuEQoGrBC4rK5) | the issue is in test code, which repairs may not modify |
| `python:S5863` | [`tests/test_s2s_providers.py:139`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWQuEQoGrBC4rK6) | the issue is in test code, which repairs may not modify |
| `python:S7497` | [`bolna/synthesizer/kalpa_synthesizer.py:695`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhaSuEQoGrBC4rLv) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:192`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLj) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:415`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLk) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:463`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLl) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/synthesizer_pool.py:472`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLm) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/navana_synthesizer.py:283`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbRuEQoGrBC4rLz) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/tts_response_cache.py:186`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc2uEQoGrBC4rMI) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:292`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLD) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:330`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLE) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLF) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/transcriber_pool.py:924`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLG) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/agent_types/graph_agent.py:396`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcnuEQoGrBC4rL6) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/freeswitch.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdouEQoGrBC4rMX) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/stream_synthesizer.py:446`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLu) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/base.py:170`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMb) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/base.py:186`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheDuEQoGrBC4rMc) | ranked below the run's repair budget of 8 |
| `python:S6890` | [`bolna/agent_manager/task_manager.py:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLW) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:421`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL4) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/elevenlabs_synthesizer.py:903`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhceuEQoGrBC4rL5) | ranked below the run's repair budget of 8 |
| `python:S6890` | [`bolna/helpers/utils.py:589`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL_) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/maya_synthesizer.py:253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbsuEQoGrBC4rL1) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:177`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMT) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:537`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMW) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/llms/openai_llm.py:182`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMN) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/llms/openai_llm.py:815`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMO) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/soniox_transcriber.py:609`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXwuEQoGrBC4rLI) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/sarvam_synthesizer.py:203`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbOuEQoGrBC4rLy) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/soniox_synthesizer.py:295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcEuEQoGrBC4rL2) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3739`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLY) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:3810`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLZ) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:7362`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLa) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8655`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLc) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:8672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLb) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9138`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLd) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:9675`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLe) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10193`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLg) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLh) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/agent_manager/task_manager.py:10295`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLf) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/lid/soniox.py:95`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMd) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/soniox.py:147`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMe) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/soniox.py:167`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheEuEQoGrBC4rMf) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL7) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL8) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL9) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/utils.py:394`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL-) | ranked below the run's repair budget of 8 |
| `python:S7493` | [`bolna/helpers/utils.py:622`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMA) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/helpers/utils.py:1253`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMB) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/helpers/utils.py:1261`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMC) | ranked below the run's repair budget of 8 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:88`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMJ) | ranked below the run's repair budget of 8 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:112`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMK) | ranked below the run's repair budget of 8 |
| `python:S5779` | [`bolna/helpers/rag_service_client.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rML) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/cartesia_synthesizer.py:209`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcZuEQoGrBC4rL3) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:320`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLS) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:351`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLT) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:551`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLU) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/deepgram_transcriber.py:636`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYGuEQoGrBC4rLV) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:327`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLN) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:360`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLO) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:601`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLP) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:631`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLQ) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/sarvam_transcriber.py:672`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhYAuEQoGrBC4rLR) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/openai_transcriber.py:581`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX6uEQoGrBC4rLL) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/input_handlers/telephony_providers/sip_trunk.py:313`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdEuEQoGrBC4rMQ) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/smallest_synthesizer.py:102`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZxuEQoGrBC4rLn) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:265`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK7) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/assemblyai_transcriber.py:387`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhWzuEQoGrBC4rK8) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/sarvam.py:108`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMY) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/lid/sarvam.py:158`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMa) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/lid/sarvam.py:161`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdquEQoGrBC4rMZ) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:110`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK_) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:433`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLA) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/azure_transcriber.py:478`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rLB) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/smallest_transcriber.py:395`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXmuEQoGrBC4rLC) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/elevenlabs_transcriber.py:312`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXzuEQoGrBC4rLJ) | ranked below the run's repair budget of 8 |
| `python:S1763` | [`bolna/synthesizer/stream_synthesizer.py:90`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLs) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/gladia_transcriber.py:444`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX3uEQoGrBC4rLK) | ranked below the run's repair budget of 8 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:227`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMU) | ranked below the run's repair budget of 8 |
| `python:S1244` | [`bolna/output_handlers/telephony_providers/sip_trunk.py:254`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMV) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/gemini_transcriber.py:424`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhX8uEQoGrBC4rLM) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/rime_synthesizer.py:153`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhbquEQoGrBC4rL0) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/pixa_transcriber.py:480`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXtuEQoGrBC4rLH) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:152`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLw) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/deepgram_synthesizer.py:259`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwha2uEQoGrBC4rLx) | ranked below the run's repair budget of 8 |
| `python:S7484` | [`bolna/synthesizer/stream_synthesizer.py:404`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLt) | ranked below the run's repair budget of 8 |
| `python:S7502` | [`bolna/input_handlers/telephony.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdjuEQoGrBC4rMS) | ranked below the run's repair budget of 8 |
| `pythonbugs:S2583` | [`bolna/llms/routing_stream.py:163`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc6uEQoGrBC4rMM) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/transcriber/google_transcriber.py:510`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXLuEQoGrBC4rK9) | ranked below the run's repair budget of 8 |
| `python:S1244` | [`bolna/transcriber/azure_transcriber.py:77`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXNuEQoGrBC4rK-) | ranked below the run's repair budget of 8 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:355`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMG) | ranked below the run's repair budget of 8 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:359`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMD) | ranked below the run's repair budget of 8 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:363`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rME) | ranked below the run's repair budget of 8 |
| `pythonsecurity:S2083` | [`bolna/helpers/utils.py:367`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMF) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:166`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLq) | ranked below the run's repair budget of 8 |
| `python:S7497` | [`bolna/synthesizer/pixa_synthesizer.py:436`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ1uEQoGrBC4rLr) | ranked below the run's repair budget of 8 |
| `python:S1143` | [`bolna/agent_manager/task_manager.py:10728`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLi) | ranked below the run's repair budget of 8 |
| `python:S8786` | [`bolna/llms/schema_forced_tool_call.py:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdAuEQoGrBC4rMP) | ranked below the run's repair budget of 8 |
| `pythonsecurity:S5131` | [`local_setup/telephony_server/plivo_api_server.py:86`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheguEQoGrBC4rMz) | ranked below the run's repair budget of 8 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:21`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM8) | ranked below the run's repair budget of 8 |
| `githubactions:S7637` | [`.github/workflows/lint.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM9) | ranked below the run's repair budget of 8 |
| `githubactions:S7637` | [`.github/workflows/publish.yml:70`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM6) | ranked below the run's repair budget of 8 |
| `docker:S6471` | [`local_setup/dockerfiles/bolna_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMq) | ranked below the run's repair budget of 8 |
| `docker:S6471` | [`local_setup/dockerfiles/plivo_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMl) | ranked below the run's repair budget of 8 |
| `docker:S6471` | [`local_setup/dockerfiles/twilio_server.Dockerfile:1`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMg) | ranked below the run's repair budget of 8 |
| `githubactions:S8544` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM_) | ranked below the run's repair budget of 8 |
| `githubactions:S8541` | [`.github/workflows/lint.yml:30`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhejuEQoGrBC4rM-) | ranked below the run's repair budget of 8 |
| `githubactions:S8541` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM4) | ranked below the run's repair budget of 8 |
| `githubactions:S8544` | [`.github/workflows/publish.yml:65`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM5) | ranked below the run's repair budget of 8 |
| `githubactions:S8541` | [`.github/workflows/security.yml:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheiuEQoGrBC4rM7) | ranked below the run's repair budget of 8 |
| `githubactions:S8541` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM0) | ranked below the run's repair budget of 8 |
| `githubactions:S8544` | [`.github/workflows/test.yml:26`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM1) | ranked below the run's repair budget of 8 |
| `githubactions:S8541` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM2) | ranked below the run's repair budget of 8 |
| `githubactions:S8544` | [`.github/workflows/test.yml:27`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhehuEQoGrBC4rM3) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMr) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:20`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMs) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMt) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:24`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMu) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMv) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:28`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMw) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMx) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/bolna_server.Dockerfile:39`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMy) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMm) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:17`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMn) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMo) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/plivo_server.Dockerfile:18`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheeuEQoGrBC4rMp) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMh) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:14`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMi) | ranked below the run's repair budget of 8 |
| `docker:S8541` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMj) | ranked below the run's repair budget of 8 |
| `docker:S8544` | [`local_setup/dockerfiles/twilio_server.Dockerfile:15`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwheIuEQoGrBC4rMk) | ranked below the run's repair budget of 8 |

## Model usage

| Tier | Model requests | Repair runs | Status at the end |
|---|---|---|---|
| claude-pro-sonnet | 91 | 15 | available |
| claude-pro-haiku | 0 | 0 | available |

## Run metrics

15 repair attempts · waited 88.5 min in 14 waits (pacing and model limits) · 12 heartbeats · 451 events.

| Tier | Tirion runs | Model requests | Input tokens | Cached input | Output tokens | Limit hits |
|---|---|---|---|---|---|---|
| claude-pro-sonnet | 15 | 91 | 2,192,333 | 1,959,306 | 27,255 | 0 |

| Step | Runs | Total time | Longest | Failed |
|---|---|---|---|---|
| tests | 14 | 30.4 min | 2.4 min | 0 |
| repair | 15 | 22.6 min | 4.3 min | 0 |
| branch-scan | 14 | 20.1 min | 1.6 min | 14 |
| baseline-tests | 1 | 2.4 min | 2.4 min | 0 |
| baseline-scan | 1 | 1.8 min | 1.8 min | 0 |
| worktree | 15 | 0.1 min | 0.0 min | 0 |
| diff | 15 | 0.1 min | 0.0 min | 0 |
| baseline | 1 | 0.0 min | 0.0 min | 0 |
| sonar-main-branch | 1 | 0.0 min | 0.0 min | 0 |
| baseline-worktree | 1 | 0.0 min | 0.0 min | 0 |
| issues | 1 | 0.0 min | 0.0 min | 0 |
| plan | 15 | 0.0 min | 0.0 min | 0 |
| scope | 15 | 0.0 min | 0.0 min | 0 |
| prioritise | 1 | 0.0 min | 0.0 min | 0 |
| clone | 1 | 0.0 min | 0.0 min | 0 |
| local-decision | 1 | 0.0 min | 0.0 min | 0 |
| final-decision | 1 | 0.0 min | 0.0 min | 0 |

## Evidence and integrity

- **Evidence log:** `events.jsonl`: 451 events, hash chain **intact**
- **First and last event:** 2026-12-21T05:04:30.694Z → 2026-12-21T07:50:51.211Z (2 h 46 min of continuous logging)
- **Longest silence between two events:** 5 min 0 s (after event 181)
- **Head hash:** `e045903f2bf8b6af11cf65fbef42c7edc072f4d5eac1c001b071aee67c734d12`
- **Writers:** 1 process(es)
- **Check it yourself:** `oracle verify-log <run folder>` recomputes every hash. Timestamps that O.R.A.C.L.E cannot forge are in SonarQube (analysis dates per analysis id above) and GitHub (PR creation times).

<sub>Generated 2026-12-21T07:50:51.209Z by O.R.A.C.L.E. Verification is independent of the repair agent: tests, diff checks and SonarQube decide.</sub>