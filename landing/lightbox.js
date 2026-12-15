(function(){var d=document.getElementById("lb");if(!d||!d.showModal)return;var im=d.querySelector("img"),p=d.querySelector("p");
document.querySelectorAll(".zoom").forEach(function(b){b.addEventListener("click",function(){im.src=b.dataset.src;im.alt=b.dataset.cap;p.textContent=b.dataset.cap;d.showModal()})});
d.querySelector(".x").addEventListener("click",function(){d.close()});
d.addEventListener("click",function(e){if(e.target===d)d.close()});})();
