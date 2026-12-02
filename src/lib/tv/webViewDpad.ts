/**
 * JavaScript snippets for navigating and scrolling WebViews with a TV D-pad.
 * Note: Cross-origin iframes cannot be accessed by injected page scripts.
 */

export const buildWebViewScrollJs = (delta: number): string =>
  `(function(){try{var d=${delta};var r=document.scrollingElement||document.documentElement||document.body;var p=r?r.scrollTop:window.scrollY;window.scrollBy(0,d);var n=r?r.scrollTop:window.scrollY;if(n===p){var a=document.querySelectorAll('*');for(var i=0;i<a.length;i++){var e=a[i];if(e.scrollHeight>e.clientHeight+4){var s=getComputedStyle(e).overflowY;if(s==='auto'||s==='scroll'){var b=e.scrollTop;e.scrollTop+=d;if(e.scrollTop!==b)break;}}}}}catch(e){}})(); true;`;

export const buildWebViewFocusStyleJs = (focusColor: string): string => {
  const safeColor = JSON.stringify(focusColor || '#FFFFFF');
  return `(function(){try{var id='__vega_tv_focus_style';if(document.getElementById(id))return;var st=document.createElement('style');st.id=id;st.textContent='a:focus,button:focus,input:focus,select:focus,textarea:focus,[role="button"]:focus,[role="link"]:focus,[tabindex]:focus,.vega-tv-focused{outline:3px solid '+${safeColor}+' !important;outline-offset:2px !important;border-radius:4px;}';(document.head||document.documentElement).appendChild(st);}catch(e){}})(); true;`;
};

export const buildWebViewStepLinkJs = (direction: 1 | -1): string =>
  `(function(){try{var sel='a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[role="button"],[role="link"],[tabindex]:not([tabindex="-1"])';var all=Array.prototype.slice.call(document.querySelectorAll(sel));var vis=all.filter(function(el){if(!el.offsetParent&&getComputedStyle(el).position!=='fixed')return false;var r=el.getBoundingClientRect();return r.width>0&&r.height>0;});if(!vis.length)return;var prev=document.querySelector('.vega-tv-focused')||document.activeElement;var idx=vis.indexOf(prev);var nextIdx=idx===-1?(direction>0?0:vis.length-1):(idx+direction+vis.length)%vis.length;if(prev&&prev.classList)prev.classList.remove('vega-tv-focused');var target=vis[nextIdx];if(target){if(target.classList)target.classList.add('vega-tv-focused');if(typeof target.focus==='function')target.focus({preventScroll:true});if(typeof target.scrollIntoView==='function')target.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'});}}catch(e){}})(); true;`;

export const WEBVIEW_ACTIVATE_FOCUSED_JS =
  `(function(){try{var el=document.querySelector('.vega-tv-focused')||document.activeElement;if(el&&el!==document.body&&el!==document.documentElement){if(typeof el.focus==='function')el.focus();if(typeof el.click==='function')el.click();}}catch(e){}})(); true;`;
