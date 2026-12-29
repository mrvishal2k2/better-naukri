// Intercepts Naukri's internal jobapi responses to extract exact applicant counts and openings
(function() {
  function saveAndDispatch(detail) {
    try {
      let el = document.getElementById('better-naukri-data');
      if (!el) {
        el = document.createElement('script');
        el.id = 'better-naukri-data';
        el.type = 'application/json';
        (document.head || document.documentElement).appendChild(el);
      }
      let merged = detail;
      if (el.textContent) {
        try {
          const prev = JSON.parse(el.textContent);
          // Search results often contain only vacancies or dates for a job we already know.
          for (const [id, stats] of Object.entries(detail)) {
            if (id === '_activeJob' || id === detail._activeJob?.jobId || !prev[id]) continue;
            const supplied = Object.entries(stats).filter(([, value]) => value != null);
            detail[id] = { ...prev[id], ...Object.fromEntries(supplied) };
          }
          merged = { ...prev, ...detail };
        } catch(e) {}
      }
      el.textContent = JSON.stringify(merged);
    } catch(e) {}
    window.dispatchEvent(new CustomEvent('better-naukri-job-stats', { detail }));
  }

  function jobIdFromUrl(url) {
    const parsed = new URL(url, window.location.origin);
    return parsed.searchParams.get('jobId') || parsed.pathname.match(/\/job\/(\d+)(?:\/|$)/)?.[1]
      || parsed.pathname.match(/-(\d{8,14})\/?$/)?.[1];
  }

  function parseAndDispatch(data, url, pageUrl) {
    if (!data || typeof data !== 'object') return;

    const stats = {};

    // 1. Check if this is a single job details response (e.g. from job posting page)
    let applyCount = data.applyCount ?? data.appliedCount ?? data.applicantCount ?? data.totalApplicants;
    let vacancy = data.vacancy ?? data.vacancies ?? data.openings ?? data.openingsCount;
    let views = data.viewCount ?? data.views ?? data.viewsCount ?? data.totalViews;
    let jobId = data.jobId || data.id;
    let createdDate = data.createdDate;
    let consultant = data.consultant;
    let hiringFor = data.hiringFor || data.companyDetail?.hiringFor;
    let isKyc = data.isKycSuccessful ?? data.companyDetail?.isKycSuccessful;

    const detail = (data.jobDetails && !Array.isArray(data.jobDetails) && typeof data.jobDetails === 'object') ? data.jobDetails :
                   (data.jobDetail && typeof data.jobDetail === 'object') ? data.jobDetail :
                   (data.jobData && typeof data.jobData === 'object') ? data.jobData : null;
    if (detail) {
      applyCount = applyCount ?? detail.applyCount ?? detail.appliedCount ?? detail.applicantCount ?? detail.totalApplicants;
      vacancy = vacancy ?? detail.vacancy ?? detail.vacancies ?? detail.openings ?? detail.openingsCount;
      views = views ?? detail.viewCount ?? detail.views ?? detail.viewsCount ?? detail.totalViews;
      jobId = jobId ?? (detail.jobId || detail.id);
      createdDate = createdDate ?? detail.createdDate;
      consultant = consultant ?? detail.consultant;
      hiringFor = hiringFor ?? (detail.hiringFor || detail.companyDetail?.hiringFor);
      isKyc = isKyc ?? detail.isKycSuccessful ?? detail.companyDetail?.isKycSuccessful;
    }

    let activeJob = null;
    if (applyCount !== undefined || vacancy !== undefined || views !== undefined || createdDate !== undefined) {
      if (!jobId) jobId = jobIdFromUrl(url) || jobIdFromUrl(pageUrl);

      const isBulkUrl = url && (url.includes('/simjobs/') || url.includes('/search/'));
      if (!isBulkUrl || (data.jobDetails && !Array.isArray(data.jobDetails))) {
        activeJob = {
          applyCount,
          vacancy,
          views,
          jobId: jobId ? String(jobId) : null,
          createdDate: createdDate || null,
          consultant: typeof consultant === 'boolean' ? consultant : null,
          hiringFor: (typeof hiringFor === 'string' && hiringFor.trim()) ? hiringFor.trim() : null,
          isKycSuccessful: typeof isKyc === 'boolean' ? isKyc : null
        };

        if (jobId) {
          stats[String(jobId)] = activeJob;
        }
      }
    }

    // 2. Check if this is a bulk search / recommended / similar jobs response
    const candidateLists = [
      Array.isArray(data.jobDetails) ? data.jobDetails : null,
      Array.isArray(data.searchResult?.jobDetails) ? data.searchResult.jobDetails : null,
      Array.isArray(data.searchResult?.jobs) ? data.searchResult.jobs : null,
      Array.isArray(data.simJobDetails?.collaborative) ? data.simJobDetails.collaborative : null,
      Array.isArray(data.simJobDetails?.content) ? data.simJobDetails.content : null,
      ...(data.simJobDetails && typeof data.simJobDetails === 'object'
          ? Object.values(data.simJobDetails).filter(Array.isArray)
          : []),
      Array.isArray(data.similarJobs) ? data.similarJobs : null,
      Array.isArray(data.suggestedJobs) ? data.suggestedJobs : null,
      Array.isArray(data.recommendedJobs) ? data.recommendedJobs : null,
      Array.isArray(data.jobs) ? data.jobs : null,
      Array.isArray(data) ? data : null
    ].filter(Boolean);

    for (const list of candidateLists) {
      for (const job of list) {
        if (!job || typeof job !== 'object') continue;
        const id = String(job.jobId || job.id || '');
        const aCount = job.applyCount ?? job.appliedCount ?? job.applicantCount ?? job.totalApplicants;
        const vac = job.vacancy ?? job.vacancies ?? job.openings ?? job.openingsCount;
        const vCount = job.viewCount ?? job.views ?? job.viewsCount ?? job.totalViews;
        if (id && (aCount !== undefined || vac !== undefined || vCount !== undefined || job.createdDate)) {
          stats[id] = {
            applyCount: aCount,
            vacancy: vac,
            views: vCount,
            createdDate: job.createdDate || null,
            consultant: typeof job.consultant === 'boolean' ? job.consultant : null
          };
        }
      }
    }

    // A late response may populate its own cache entry, never the next page's fallback.
    if (activeJob && pageUrl === window.location.href) {
      saveAndDispatch({ ...stats, _activeJob: activeJob });
    } else if (Object.keys(stats).length > 0) {
      saveAndDispatch(stats);
    }
  }

  function checkUrl(url) {
    if (!url) return false;
    const str = typeof url === 'string' ? url : (url instanceof URL ? url.href : String(url.url || url.href || url || ''));
    const lower = str.toLowerCase();
    return lower.includes('jobapi') || lower.includes('job-api') || lower.includes('/job/') || lower.includes('search');
  }

  function getUrlString(target) {
    if (!target) return '';
    if (typeof target === 'string') return target;
    if (target instanceof URL) return target.href;
    return String(target.url || target.href || '');
  }

  // Intercept window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function(...args) {
      const pageUrl = window.location.href;
      const res = await origFetch.apply(this, args);
      try {
        const urlStr = getUrlString(args[0]);
        if (checkUrl(urlStr)) {
          res.clone().json().then(data => parseAndDispatch(data, urlStr, pageUrl)).catch(() => {});
        }
      } catch (e) {}
      return res;
    };
  }

  // Intercept XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    this._bnUrl = getUrlString(url);
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    const pageUrl = window.location.href;
    this.addEventListener('load', function() {
      try {
        if (checkUrl(this._bnUrl)) {
          let data = null;
          if (this.responseType === 'json') {
            data = this.response;
          } else if (this.responseType === '' || this.responseType === 'text') {
            data = JSON.parse(this.responseText);
          }
          if (data) {
            parseAndDispatch(data, this._bnUrl, pageUrl);
          }
        }
      } catch (e) {}
    }, { once: true });
    return origSend.apply(this, arguments);
  };

  // Also check if initial state is already attached to window (SSR support)
  const initialUrl = window.location.href;
  function checkInitialState() {
    try {
      const state = window.__INITIAL_STATE__ || window.__PRELOADED_STATE__ || window.__NEXT_DATA__;
      if (state) {
        const unwrapped = state.props?.pageProps || state.initialState || state;
        parseAndDispatch(unwrapped, initialUrl, initialUrl);
      }
    } catch (e) {}
  }
  setTimeout(checkInitialState, 100);
  setTimeout(checkInitialState, 500);
  setTimeout(checkInitialState, 1500);
})();

