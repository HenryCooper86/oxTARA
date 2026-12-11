# Model providers

The AI assistant is optional. oxTARA starts with its built-in automotive knowledge base selected,
so no API key or network connection is needed. Nothing the assistant drafts enters an analysis or
a report until an engineer accepts it, and every structured generation is kept in the AI evidence
ledger.

## Add a provider

Open **Settings → Model providers**, add one or more named profiles, and activate a ready one.

| Protocol | Example providers | Key required |
|---|---|---|
| Built-in | oxTARA automotive knowledge base | No |
| Ollama native | Ollama at `http://localhost:11434` | No |
| OpenAI-compatible | OpenAI, DeepSeek, OpenRouter, Groq, LM Studio, custom endpoints | Depends on the provider |
| Anthropic Messages | Anthropic | Yes |
| Gemini | Google Gemini | Yes |

**Discover models** checks connectivity and loads the provider's model list without spending
generation tokens.

## Routing

- **Manual selection** uses only the active profile.
- **Priority fallback** tries other enabled profiles in ascending priority, but only when the
  current provider fails before sending any response content. A response never mixes output from
  two models.

## Where settings and keys are stored

Provider profiles are stored locally in the app-data directory. On desktop, API keys go to the
operating system's credential store (Keychain, Credential Manager or Secret Service) and are
removed from `settings.json`. The browser build keeps its settings in that browser profile.
