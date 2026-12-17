/**
 * Custom JavaScript for Transport Department Portal
 * Government of Jharkhand
 */

/* Do not globally swallow errors. Handle failures at the component or request
 * boundary, and keep server-side error responses generic in the web-server config. */

(function($) {
    'use strict';

    $(document).ready(function() {
        // Dropdown hover on desktop (using Bootstrap 5 API)
        if ($(window).width() >= 992) {
            $(document).on('mouseenter', '.morth-nav-row .nav-item.dropdown', function() {
                var toggle = $(this).find('.dropdown-toggle')[0];
                if (toggle) {
                    var dd = bootstrap.Dropdown.getOrCreateInstance(toggle);
                    dd.show();
                }
            }).on('mouseleave', '.morth-nav-row .nav-item.dropdown', function() {
                var toggle = $(this).find('.dropdown-toggle')[0];
                if (toggle) {
                    var dd = bootstrap.Dropdown.getOrCreateInstance(toggle);
                    dd.hide();
                }
            });
        }

        // Smooth scroll ONLY for non-toggle internal anchor links
        $(document).on('click', 'a[href^="#"]:not([data-bs-toggle]):not([role="button"])', function(e) {
            var href = $(this).attr('href');
            if (href && href !== '#' && href.length > 1) {
                var target = $(href);
                if (target.length) {
                    e.preventDefault();
                    $('html, body').stop().animate({
                        scrollTop: target.offset().top - 80
                    }, 400);
                }
            }
        });

        // Universal Accordion Collapse Delegation Fix (Bootstrap 5 compatible)
        $(document).on('click', '[data-bs-toggle="collapse"]:not(.navbar-toggler)', function(e) {
            var targetId = $(this).attr('href') || $(this).attr('data-bs-target');
            if (!targetId || targetId === '#') return;

            var $target = $(targetId);
            if ($target.length) {
                e.preventDefault();
                e.stopPropagation();

                var parentSelector = $(this).attr('data-bs-parent');
                if (parentSelector && $(parentSelector).length) {
                    var $parent = $(parentSelector);
                    // Close other sibling collapse panels inside parent accordion
                    $parent.find('.collapse.show').not($target).each(function() {
                        var bsCollapse = bootstrap.Collapse.getInstance(this);
                        if (bsCollapse) bsCollapse.hide();
                    });
                }

                // Toggle the target collapse
                var bsCollapse = bootstrap.Collapse.getOrCreateInstance($target[0], { toggle: false });
                if ($target.hasClass('show')) {
                    bsCollapse.hide();
                } else {
                    bsCollapse.show();
                }
            }
        });
    });

})(jQuery);


/* ------------------------------------------------------------------------
 * CSP-safe event wiring (no inline handlers, no javascript: URLs).
 * Markup carries data-action / data-filter attributes; behaviour lives here so
 * the Content-Security-Policy can use script-src 'self' without 'unsafe-inline'.
 * ---------------------------------------------------------------------- */
(function () {
    'use strict';

    function setDisplay(nodes, test, shown) {
        nodes.forEach(function (node) {
            node.style.display = test(node) ? shown : 'none';
        });
    }

    function filterCards(inputId, cardSelector, shown) {
        var input = document.getElementById(inputId);
        if (!input) return;
        input.addEventListener('keyup', function () {
            var q = input.value.toLowerCase();
            setDisplay(document.querySelectorAll(cardSelector), function (card) {
                return (card.getAttribute('data-search') || '').indexOf(q) !== -1;
            }, shown);
        });
    }

    document.addEventListener('DOMContentLoaded', function () {
        filterCards('actsSearchInput', '.act-card-item', 'block');
        filterCards('contactSearchInput', '.contact-card-item', 'flex');
        filterCards('rtoSearchInput', '.rto-card-item', 'flex');
    });

    document.addEventListener('click', function (event) {
        var el = event.target.closest ? event.target.closest('[data-action]') : null;
        if (!el) return;
        var action = el.getAttribute('data-action');
        var engine = window.RenderEngine;

        if (el.tagName === 'A') event.preventDefault();

        switch (action) {
            case 'font-size':
                if (engine) engine.changeFontSize(parseInt(el.getAttribute('data-delta'), 10) || 0);
                break;
            case 'contrast':
                if (engine) engine.toggleContrast();
                break;
            case 'repo-filter':
                if (engine) engine.renderRepositoryDesk(el.getAttribute('data-cat'));
                break;
            case 'gallery-filter':
                if (engine) engine.renderMediaGallery(el.getAttribute('data-cat'));
                break;
            case 'social-tab':
                if (engine) engine.renderSocialMediaHub(el.getAttribute('data-tab'));
                break;
            case 'page-font': /* legacy A- / A / A+ links on policy pages */
                var px = (parseInt(el.getAttribute('data-px'), 10) || 14) + 'px';
                document.querySelectorAll('p').forEach(function (p) { p.style.fontSize = px; });
                break;
            case 'contact-category':
                document.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
                el.classList.add('active');
                var cat = el.getAttribute('data-cat');
                ['hq', 'rta', 'dto', 'mvi', 'helpdesk'].forEach(function (g) {
                    var section = document.getElementById('sec-' + g);
                    if (section) section.style.display = (cat === 'all' || cat === g) ? 'block' : 'none';
                });
                break;
            case 'sign-tab':
                document.querySelectorAll('.sign-tab-btn').forEach(function (b) {
                    b.classList.remove('active');
                    b.style.background = '#f3f8f4';
                    b.style.color = '#26382b';
                });
                document.querySelectorAll('.sign-tab-pane').forEach(function (pane) { pane.style.display = 'none'; });
                el.classList.add('active');
                el.style.background = '#007541';
                el.style.color = '#ffffff';
                var target = document.getElementById('pane-' + el.getAttribute('data-tab'));
                if (target) target.style.display = 'block';
                break;
            default: /* 'noop' and unknown actions: nothing to do */
                break;
        }
    });
})();
