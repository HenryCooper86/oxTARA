use std::future::Future;

// ---------------- Live OSV advisory fetch ----------------

// Sequential, capped purl list for a daily advisory fetch: one request per component, 15 s
// timeout each, transport only (raw JSON bodies back; every interpretation happens in TS).
const OSV_QUERY_URL: &str = "https://api.osv.dev/v1/query";
const OSV_MAX_PURLS: usize = 100;
const OSV_MAX_PAGES: usize = 3;

#[derive(serde::Serialize)]
pub(crate) struct OsvFetchResult {
    pub purl: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Deduplicates and shape-checks purls, refusing a batch above the cap with a plain sentence
/// naming the count — a huge SBOM is a batching problem, not a browser-side daily fetch.
pub(crate) fn sanitize_purls(purls: Vec<String>) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<String> = Vec::new();
    for purl in purls.into_iter().map(|p| p.trim().to_string()) {
        if purl.is_empty() || !seen.insert(purl.clone()) {
            continue;
        }
        if !purl.starts_with("pkg:") {
            return Err(format!("not a package url: {purl}"));
        }
        out.push(purl);
    }
    if out.len() > OSV_MAX_PURLS {
        return Err(format!(
            "{} components exceed the {}-component live-fetch limit; import an OSV export instead",
            out.len(),
            OSV_MAX_PURLS
        ));
    }
    Ok(out)
}

#[tauri::command]
pub(crate) async fn fetch_osv_advisories(
    purls: Vec<String>,
) -> Result<Vec<OsvFetchResult>, String> {
    let purls = sanitize_purls(purls)?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let mut results = Vec::with_capacity(purls.len());
    for purl in purls {
        let client = &client;
        let result = osv_fetch_one(purl, |payload| async move {
            let response = client.post(OSV_QUERY_URL).json(&payload).send().await;
            match response {
                Ok(resp) if resp.status().is_success() => match resp.text().await {
                    Ok(body) => serde_json::from_str::<serde_json::Value>(&body)
                        .map_err(|e| format!("cannot parse OSV response: {e}")),
                    Err(e) => Err(format!("cannot read body: {e}")),
                },
                Ok(resp) => Err(format!("OSV returned {}", resp.status())),
                Err(e) => Err(format!("cannot reach OSV: {e}")),
            }
        })
        .await;
        results.push(result);
    }
    Ok(results)
}

/// Fetches one purl's advisories by pulling query pages through `fetch_page` (a POST to
/// OSV_QUERY_URL in production), merging every page's vulns into one body so the TS
/// contract stays one-result-per-purl. OSV paginates long package histories with
/// `next_page_token`; a token still pending after OSV_MAX_PAGES pages means the history
/// is incomplete — that is refused with an error naming the cap, never returned as a
/// successful, silently truncated fetch.
async fn osv_fetch_one<F, Fut>(purl: String, mut fetch_page: F) -> OsvFetchResult
where
    F: FnMut(serde_json::Value) -> Fut,
    Fut: Future<Output = Result<serde_json::Value, String>>,
{
    let mut vulns: Vec<serde_json::Value> = Vec::new();
    let mut page_token: Option<String> = None;
    for _page in 0..OSV_MAX_PAGES {
        let mut payload = serde_json::json!({ "package": { "purl": &purl } });
        if let Some(token) = &page_token {
            payload["page_token"] = serde_json::json!(token);
        }
        let page = match fetch_page(payload).await {
            Ok(page) => page,
            Err(error) => {
                return OsvFetchResult {
                    purl,
                    ok: false,
                    body: None,
                    error: Some(error),
                }
            }
        };
        if let Some(page_vulns) = page.get("vulns").and_then(|v| v.as_array()) {
            vulns.extend(page_vulns.iter().cloned());
        }
        page_token = page
            .get("next_page_token")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        if page_token.is_none() {
            break;
        }
    }
    if page_token.is_some() {
        return OsvFetchResult {
            purl,
            ok: false,
            body: None,
            error: Some(format!(
                "OSV pagination limit reached ({OSV_MAX_PAGES} pages); the package history \
                 is incomplete — narrow the query or raise OSV_MAX_PAGES"
            )),
        };
    }
    OsvFetchResult {
        purl,
        ok: true,
        body: Some(osv_pages_to_document(&vulns)),
        error: None,
    }
}

/// One OSV query-response document per purl: `{"vulns":[…]}` — the shape the TS merge expects.
fn osv_pages_to_document(vulns: &[serde_json::Value]) -> String {
    serde_json::json!({ "vulns": vulns }).to_string()
}

// ---------------- Live NVD CVE feed ----------------

// NVD CVE feed, same transport-only posture: sequential, one results page per CPE (we ask
// for 50 records and say so in the UI), 1 s spacing to respect the no-key rate limit, plain
// per-CPE error sentences back.
const NVD_CVES_URL: &str = "https://services.nvd.nist.gov/rest/json/cves/2.0";
const NVD_MAX_CPES: usize = 50;

#[derive(serde::Serialize)]
pub(crate) struct NvdFetchResult {
    pub cpe: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Deduplicates and shape-checks CPEs (2.3 or 2.2 prefixed), refusing a batch above the cap.
pub(crate) fn sanitize_cpes(cpes: Vec<String>) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<String> = Vec::new();
    for cpe in cpes.into_iter().map(|c| c.trim().to_string()) {
        if cpe.is_empty() || !seen.insert(cpe.clone()) {
            continue;
        }
        if !(cpe.starts_with("cpe:2.") || cpe.starts_with("cpe:/")) {
            return Err(format!("not a CPE: {cpe}"));
        }
        out.push(cpe);
    }
    if out.len() > NVD_MAX_CPES {
        return Err(format!(
            "{} components exceed the {}-component live-fetch limit; import an NVD export instead",
            out.len(),
            NVD_MAX_CPES
        ));
    }
    Ok(out)
}

#[tauri::command]
pub(crate) async fn fetch_nvd_advisories(cpes: Vec<String>) -> Result<Vec<NvdFetchResult>, String> {
    let cpes = sanitize_cpes(cpes)?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let mut results = Vec::with_capacity(cpes.len());
    for (index, cpe) in cpes.into_iter().enumerate() {
        if index > 0 {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
        let url = format!(
            "{NVD_CVES_URL}?cpeName={}&resultsPerPage=50",
            urlencode(&cpe)
        );
        let response = client.get(&url).send().await;
        let result = match response {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(body) => NvdFetchResult {
                    cpe,
                    ok: true,
                    body: Some(body),
                    error: None,
                },
                Err(e) => NvdFetchResult {
                    cpe,
                    ok: false,
                    body: None,
                    error: Some(format!("cannot read body: {e}")),
                },
            },
            Ok(resp) => NvdFetchResult {
                cpe,
                ok: false,
                body: None,
                error: Some(format!(
                    "NVD returned {} (rate limits apply without an API key)",
                    resp.status()
                )),
            },
            Err(e) => NvdFetchResult {
                cpe,
                ok: false,
                body: None,
                error: Some(format!("cannot reach NVD: {e}")),
            },
        };
        results.push(result);
    }
    Ok(results)
}

/// Percent-encoding for the query string (CPEs contain `:` and `*`).
fn urlencode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_purls_dedupes_and_rejects_oversized_batches() {
        assert_eq!(
            sanitize_purls(vec![
                " pkg:a/b@1 ".into(),
                "pkg:a/b@1".into(),
                "pkg:c/d@2".into()
            ])
            .unwrap(),
            vec!["pkg:a/b@1".to_string(), "pkg:c/d@2".to_string()]
        );
        assert!(sanitize_purls(vec!["https://example.com".into()]).is_err());
        let oversized: Vec<String> = (0..101).map(|i| format!("pkg:a/b@{i}")).collect();
        let message = sanitize_purls(oversized).unwrap_err();
        assert!(message.contains("exceed the 100-component"));
    }

    #[tokio::test]
    #[ignore = "requires the live OSV service; run explicitly for transport verification"]
    async fn live_osv_transport_returns_advisories() {
        let results = fetch_osv_advisories(vec!["pkg:npm/lodash@4.17.20".into()])
            .await
            .unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].ok, "{:?}", results[0].error);
        let body: serde_json::Value =
            serde_json::from_str(results[0].body.as_ref().unwrap()).unwrap();
        assert!(!body["vulns"].as_array().unwrap().is_empty());
    }

    #[tokio::test]
    #[ignore = "requires the live NVD service; run explicitly for transport verification"]
    async fn live_nvd_transport_returns_advisories() {
        let results =
            fetch_nvd_advisories(vec!["cpe:2.3:a:apache:log4j:2.14.1:*:*:*:*:*:*:*".into()])
                .await
                .unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].ok, "{:?}", results[0].error);
        let body: serde_json::Value =
            serde_json::from_str(results[0].body.as_ref().unwrap()).unwrap();
        assert!(!body["vulnerabilities"].as_array().unwrap().is_empty());
    }

    #[test]
    fn osv_pages_merge_into_one_document_per_purl() {
        let vulns = vec![
            serde_json::json!({"id": "GHSA-1"}),
            serde_json::json!({"id": "GHSA-2"}),
        ];
        let document = osv_pages_to_document(&vulns);
        let parsed: serde_json::Value = serde_json::from_str(&document).unwrap();
        assert_eq!(parsed["vulns"].as_array().unwrap().len(), 2);
        assert!(osv_pages_to_document(&[]).contains("\"vulns\":[]"));
    }

    #[tokio::test]
    async fn osv_pagination_cap_fails_instead_of_truncating_silently() {
        let requests = std::cell::Cell::new(0usize);
        let result = osv_fetch_one("pkg:npm/ever-paginating@1.0.0".into(), |payload| {
            assert!(payload["package"]["purl"]
                .as_str()
                .unwrap()
                .starts_with("pkg:npm/"));
            let follow_up = requests.get() > 0;
            requests.set(requests.get() + 1);
            assert_eq!(
                payload["page_token"].as_str(),
                if follow_up { Some("keep-going") } else { None }
            );
            async move {
                Ok::<serde_json::Value, String>(serde_json::json!(
                    { "vulns": [{ "id": "GHSA-endless" }], "next_page_token": "keep-going" }
                ))
            }
        })
        .await;
        assert_eq!(requests.get(), OSV_MAX_PAGES);
        assert!(!result.ok);
        assert!(result.body.is_none());
        let error = result.error.as_deref().unwrap();
        assert!(
            error.contains("OSV pagination limit reached (3 pages)"),
            "{error}"
        );
        assert!(
            error.contains("the package history is incomplete"),
            "{error}"
        );
    }

    #[tokio::test]
    async fn osv_pages_follow_the_token_until_it_runs_out() {
        let remaining = std::cell::Cell::new(2usize);
        let result = osv_fetch_one("pkg:npm/paged@2.0.0".into(), |payload| {
            let first = remaining.get() == 2;
            remaining.set(remaining.get() - 1);
            assert_eq!(
                payload["page_token"].as_str(),
                if first { None } else { Some("page-2") }
            );
            let page = if first {
                serde_json::json!(
                    { "vulns": [{ "id": "GHSA-1" }], "next_page_token": "page-2" }
                )
            } else {
                serde_json::json!({ "vulns": [{ "id": "GHSA-2" }, { "id": "GHSA-3" }] })
            };
            async move { Ok::<serde_json::Value, String>(page) }
        })
        .await;
        assert!(result.ok, "{:?}", result.error);
        let body: serde_json::Value =
            serde_json::from_str(result.body.as_deref().unwrap()).unwrap();
        let ids: Vec<&str> = body["vulns"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, vec!["GHSA-1", "GHSA-2", "GHSA-3"]);
    }

    #[test]
    fn sanitize_cpes_dedupes_and_rejects_non_cpes() {
        let cleaned = sanitize_cpes(vec![
            "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*".into(),
            " cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:* ".into(),
            "cpe:/a:mbedtls:mbedtls:3.2.1".into(),
        ])
        .unwrap();
        assert_eq!(cleaned.len(), 2);
        assert!(sanitize_cpes(vec!["pkg:golang/golang.org/x/crypto".into()]).is_err());
    }

    #[test]
    fn urlencode_encodes_reserved_characters() {
        assert_eq!(
            urlencode("cpe:2.3:a:*:mbedtls:3.2.1"),
            "cpe%3A2.3%3Aa%3A%2A%3Ambedtls%3A3.2.1"
        );
    }
}
