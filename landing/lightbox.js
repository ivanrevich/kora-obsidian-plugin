(function(){var d=document.getElementById("lb");if(!d||!d.showModal)return;var im=d.querySelector("img"),p=d.querySelector("p");
document.querySelectorAll(".zoom").forEach(function(b){b.addEventListener("click",function(){im.src=b.dataset.src;im.alt=b.dataset.cap;p.textContent=b.dataset.cap;d.showModal()})});
d.querySelector(".x").addEventListener("click",function(){d.close()});
d.addEventListener("click",function(e){if(e.target===d)d.close()});})();

(function(){var tabs=[].slice.call(document.querySelectorAll(".tab"));if(!tabs.length)return;var ua=navigator.userAgent||"",os=/Windows/i.test(ua)?"win":/Android/i.test(ua)?"linux":/Mac|iPhone|iPad/i.test(ua)?"mac":"linux";
function sel(o){tabs.forEach(function(t){t.setAttribute("aria-selected",t.dataset.os===o?"true":"false")});document.querySelectorAll(".pane").forEach(function(p){p.hidden=p.dataset.pane!==o})}
tabs.forEach(function(t){t.addEventListener("click",function(){sel(t.dataset.os)})});sel(os)})();
document.querySelectorAll(".copy").forEach(function(b){b.addEventListener("click",function(){var el=document.getElementById(b.dataset.copy),t=el?el.textContent:"";var ok=function(){var o=b.textContent;b.textContent=b.dataset.done;setTimeout(function(){b.textContent=o},1600)};
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,function(){})}else{var a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();try{document.execCommand("copy");ok()}catch(e){}document.body.removeChild(a)}})});
